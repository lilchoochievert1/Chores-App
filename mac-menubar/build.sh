#!/bin/sh
# Builds "Home Chores.app" (a menu bar app) into ~/Applications with the Swift command line tools. No Xcode needed.
set -e
cd "$(dirname "$0")"
APP="$HOME/Applications/Home Chores.app"
rm -rf "$APP" && mkdir -p "$APP/Contents/MacOS"
swiftc -O -swift-version 5 main.swift -o "$APP/Contents/MacOS/HomeChores"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.homechores.mac</string>
<key>CFBundleName</key><string>Home Chores</string>
<key>CFBundleExecutable</key><string>HomeChores</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Home Chores setup</string><key>CFBundleURLSchemes</key><array><string>chorestoday</string></array></dict></array>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
echo "Built $APP"
