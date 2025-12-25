#!/bin/bash

# Script to view logs from the installed APK
# Usage: ./scripts/view-logs.sh

echo "📱 Viewing logs from CarDamageAnalyzer APK..."
echo ""
echo "Available log filters:"
echo "  1. All logs (everything)"
echo "  2. React Native logs only"
echo "  3. WebView logs only"
echo "  4. Errors only"
echo "  5. Save logs to file"
echo ""
read -p "Choose option (1-5): " choice

case $choice in
  1)
    echo "📋 Showing all logs (press Ctrl+C to stop)..."
    adb logcat | grep -i "cardamageanalyzer\|reactnative\|webview\|sync\|api"
    ;;
  2)
    echo "📋 Showing React Native logs only (press Ctrl+C to stop)..."
    adb logcat | grep -E "ReactNative|ReactNativeJS|CardDamageAnalyzer"
    ;;
  3)
    echo "📋 Showing WebView logs only (press Ctrl+C to stop)..."
    adb logcat | grep -E "WebView|webview|🌐|❌.*WebView"
    ;;
  4)
    echo "📋 Showing errors only (press Ctrl+C to stop)..."
    adb logcat *:E | grep -i "cardamageanalyzer\|reactnative\|webview\|sync\|api\|error"
    ;;
  5)
    filename="logs_$(date +%Y%m%d_%H%M%S).txt"
    echo "📋 Saving logs to $filename (press Ctrl+C to stop)..."
    adb logcat | grep -i "cardamageanalyzer\|reactnative\|webview\|sync\|api" > "$filename"
    echo "✅ Logs saved to $filename"
    ;;
  *)
    echo "Invalid option"
    ;;
esac













