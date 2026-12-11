// Paste the web app config from Firebase console → Project settings → General → Your apps → Web app.
// These values are not secrets: who can read or change your chores is decided by firestore.rules.
export const firebaseConfig = {
  apiKey: "AIzaSyCbwflZsHdeSdbWsFIlBDT6k9Or0NGIVm0",
  authDomain: "chorey-9000a.firebaseapp.com",
  projectId: "chorey-9000a",
  storageBucket: "chorey-9000a.firebasestorage.app",
  messagingSenderId: "284094242531",
  appId: "1:284094242531:web:df85070bb7482b8172afd6",
  measurementId: "G-NYDXKT31BC"
};

// Optional extra check in the app. Leave empty to keep your email addresses out of this
// public repo: the real access list lives only in the Firestore rules in the Firebase console.
export const allowedEmails = [];

// Optional Web Push certificate key from Firebase Console → Project settings → Cloud Messaging → Web Push certificates.
export const vapidKey = 'BENar36rLbifiiOefXkjsTV1IuD8q8Cf8CK5KD3yA_Rnh1Tx0OF59mbaHfF__uNiRuwTRhUr53W4xSU7PjdT_kc';
