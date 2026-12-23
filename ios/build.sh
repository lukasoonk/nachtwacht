#!/bin/bash
# Bouwt Nachtwacht.app: ./build.sh iphoneos|iphonesimulator uitvoermap
set -euo pipefail
SDK=$1; mkdir -p "$2"; OUT=$(cd "$2" && pwd); cd "$(dirname "$0")"; APP="$OUT/Nachtwacht.app"
[ "$SDK" = iphoneos ] && T=arm64-apple-ios16.0 PLAT=iPhoneOS || T=arm64-apple-ios16.0-simulator PLAT=iPhoneSimulator
rm -rf "$APP"; mkdir -p "$APP/web"
xcrun -sdk "$SDK" swiftc -O -swift-version 5 -target "$T" -module-name Nachtwacht Core.swift BandLink.swift Planner.swift App.swift -o "$APP/Nachtwacht"
cp Info.plist AppIcon60x60@2x.png AppIcon60x60@3x.png "$APP/"
P="$APP/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleSupportedPlatforms array" -c "Add :CFBundleSupportedPlatforms:0 string $PLAT" -c "Add :DTPlatformName string $SDK" -c "Add :DTSDKName string $SDK$(xcrun --sdk "$SDK" --show-sdk-version)" -c "Set :CFBundleVersion ${GITHUB_RUN_NUMBER:-1}" "$P"
plutil -convert binary1 "$P"
cp -R ../index.html ../style.css ../aanpassen.js ../icon.svg ../manifest.webmanifest ../js "$APP/web/"
