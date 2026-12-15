// Turns a spoken sentence into chore fields with Claude. The API key is a Firebase secret.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const Anthropic = require('@anthropic-ai/sdk');
const admin = require('firebase-admin');

const { newWidgetKey } = require('./widget');

const apiKey = defineSecret('ANTHROPIC_API_KEY');

const clip = (v, n) => String(v ?? '').slice(0, n);
const names = (list, n = 40) => [...new Set((Array.isArray(list) ? list : []).slice(0, n).map((x) => clip(x, 40)).filter(Boolean))];

// Only the household may call this (it spends money). Set ALLOWED_EMAILS in functions/.env.
function household(req) {
  const allowed = (process.env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const t = req.auth?.token;
  if (!t?.email_verified || !allowed.includes(String(t.email).toLowerCase())) throw new HttpsError('permission-denied', 'Not a household account.');
}

exports.voice = onCall({ secrets: [apiKey], maxInstances: 2, timeoutSeconds: 60 }, async (req) => {
  household(req);
  const d = req.data || {};
  if (d.op === 'widgetKey') return { key: await newWidgetKey(req.auth.token.email, clip(d.personId, 60), d.device === 'mac' ? 'mac' : 'android') };
  if (d.op === 'pushCheck' || d.op === 'pushTest') return pushOps(d);
  const noteRef = admin.firestore().doc('household/about');
  if (d.op === 'getNote') return { note: (await noteRef.get()).data()?.note || '' };
  if (d.op === 'setNote') { await noteRef.set({ note: clip(d.note, 2000) }); return { ok: true }; }

  const text = clip(d.text, 600).trim();
  if (!text) throw new HttpsError('invalid-argument', 'Nothing to read.');
  const people = names(d.people);
  const categories = names(d.categories);
  const personal = names(d.personalCategories);
  const note = (await noteRef.get()).data()?.note || '';
  // Open chores the speaker can see, so "put the bathroom under Saturday clean" can point at real ones.
  const existing = (Array.isArray(d.existing) ? d.existing : []).slice(0, 80)
    .map((x) => ({ id: clip(x?.id, 60), title: clip(x?.title, 80) })).filter((x) => x.id && x.title);
  const ids = existing.map((x) => x.id);

  const str = { type: 'string' };
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'title', 'who', 'mode', 'due', 'time', 'repeat', 'category', 'priority', 'personal', 'steps', 'inOrder', 'groupTarget', 'groupMembers', 'changeIds', 'markDone', 'setWho'],
    properties: {
      action: { type: 'string', enum: ['add', 'group', 'change'] },
      changeIds: { type: 'array', items: ids.length ? { type: 'string', enum: ids } : str },
      markDone: { type: 'boolean' },
      setWho: { type: 'string', enum: ['', 'Either', 'Both', ...people] },
      steps: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['title', 'who'], properties: { title: str, who: { type: 'string', enum: ['', ...people] } } },
      },
      inOrder: { type: 'boolean' },
      groupTarget: { type: 'string', enum: ['', ...ids] },
      groupMembers: { type: 'array', items: ids.length ? { type: 'string', enum: ids } : str },
      title: str,
      who: { type: 'array', items: people.length ? { type: 'string', enum: people } : str },
      mode: { type: 'string', enum: ['any', 'each'] },
      due: str,
      time: str,
      repeat: str,
      category: { type: 'string', enum: ['', ...new Set([...categories, ...personal])] },
      priority: { type: 'integer', enum: [0, 1, 2, 3, 4] },
      personal: { type: 'boolean' },
    },
  };

  const system = `You turn one spoken sentence into a chore for a household to-do app. The sentence comes from speech recognition, so names are often misspelled: always use the spelling from the lists and the household note below, even if the sentence has a sound-alike.
Today is ${clip(d.today, 10)} (${clip(d.weekday, 10)}) and the time is ${clip(d.now, 5)}. The speaker is ${clip(d.me, 40) || 'unknown'}.
People: ${people.join(', ')}.
Shared categories: ${categories.join(', ') || 'none'}.
Speaker's private categories: ${personal.join(', ') || 'none'}.
About the household: ${note || 'nothing noted'}

Open chores that already exist (id: title):
${existing.map((x) => `${x.id}: ${x.title}`).join('\n') || 'none'}

First decide the action from how the sentence is phrased. A request to remember or do something later ("remind me to…", "I need to…", "we have to…", "add…") is always "add".
- "group": the speaker wants to organize chores that already exist, for example "put the bathroom and the kitchen under Saturday clean", "group the closet and the garage into spring cleaning" or "make mop floors part of the weekend reset". groupMembers are the ids of the existing chores to move; groupTarget is the id of the existing chore they go under, or "" if the speaker names a new one, in which case put its name in title. Only use ids from the list, and match by meaning because speech is misspelled.
- "change": the speaker talks about existing chores and wants them updated: "I did the dishes" or "mark mop floors done" (markDone true), "push the vet to Friday" (due is the new date), "give the recycling to Sofia" or "make laundry both of us" or "make the trash either" (setWho is a person, "Both" or "Either"), "make the roof urgent" (priority), "move the drill to errands" (category). changeIds are the matching existing ids; only fill the fields being changed and leave the rest empty, "" or 0. A time or repeat is never changed this way.
- "add": anything else, a new chore. Leave groupTarget "", groupMembers and changeIds empty, markDone false and setWho "".
A new chore can have steps when the speaker lists several parts: "laundry: wash, dry, then fold" gives title "Laundry" and three steps. A step's who is a person only if one is named for that step. inOrder is true when the order matters ("then", "first", "after that"), false for an unordered list. With no parts mentioned, steps is empty and inOrder false. For "group", steps is empty.

Fields:
- title: short action, without the who, when, or how often, and without request words such as "can you", "remind me to" or "add a task to".
- who: people named; "I"/"me" is the speaker; "we"/"us" is everyone. Empty if nobody is mentioned.
- mode: "each" only if every person must do it separately, otherwise "any".
- due: YYYY-MM-DD, or "" if no date is implied. A repeating chore with no date starts today.
- time: "HH:MM" (24-hour) for a clock time or a relative one such as "in 20 minutes" (add it to the current time, and move due to the next day if it passes midnight), or up to two clock times as "HH:MM,HH:MM" (e.g. "9am and 9pm" is "09:00,21:00"), or a comma list from morning,afternoon,evening,night, or "".
- repeat: "", daily, weekdays, weekends, weekly, biweekly, monthly, quarterly, yearly, "every:N:d|w|m", or "days:" followed by weekday numbers with 0=Sunday (e.g. days:1,4).
- category: the best fit from the lists, or "" if none fits.
- priority: 1 low, 2 normal, 3 high, 4 urgent, 0 if not indicated.
- personal: true only if the speaker says it is private or personal, or it clearly belongs in a private category such as work.`;

  let res;
  try {
    res = await new Anthropic({ apiKey: apiKey.value() }).messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 4000,
      system,
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: text }],
    });
  } catch (e) {
    console.error('Claude request failed', e.status, e.message);
    throw new HttpsError('unavailable', e.status === 401 ? 'The Claude API key was rejected.' : 'Couldn’t reach Claude. Try again.');
  }
  const out = res.content.find((b) => b.type === 'text');
  if (res.stop_reason !== 'end_turn' || !out) throw new HttpsError('internal', 'Couldn’t read that. Try rephrasing.');
  return { chore: JSON.parse(out.text) };
});

// Notification diagnostics: who is registered to get push, and a real test through the same path reminders use.
async function pushOps(d) {
  const db = admin.firestore();
  const id = clip(d.id, 120);
  if (d.op === 'pushCheck') {
    const [dev, ppl] = await Promise.all([db.collection('devices').get(), db.collection('people').get()]);
    const names = Object.fromEntries(ppl.docs.map((x) => [x.id, x.data().name]));
    return {
      mine: !!id && dev.docs.some((x) => x.id === id),
      mineWho: id ? (() => { const m = dev.docs.find((x) => x.id === id)?.data(); return m ? (m.personId ? names[m.personId] || '?' : '') : null; })() : null,
      devices: dev.docs.map((x) => ({ id: x.id, who: x.data().personId ? names[x.data().personId] || '?' : '', hours: Math.round((Date.now() - (x.data().updatedAt || 0)) / 36e5) })),
    };
  }
  const doc = id ? await db.doc('devices/' + id).get() : null;
  if (!doc?.exists) return { ok: false, reason: 'not-registered' };
  try {
    await admin.messaging().send({
      token: doc.data().token,
      notification: { title: 'Home chores', body: 'Test from the server: notifications reach this phone.' },
      data: { title: 'Home chores', body: 'Test from the server: notifications reach this phone.', tag: 'push-test', url: './#today' },
    });
    return { ok: true, who: doc.data().personId || '' };
  } catch (e) {
    if (/not-registered|invalid-registration/.test(e.code || '')) await doc.ref.delete();
    return { ok: false, reason: e.code || 'send-failed' };
  }
}
