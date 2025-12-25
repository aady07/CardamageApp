#!/bin/bash

# Simple script to get logs from your phone
# Make sure: 1) Phone connected via USB, 2) USB Debugging enabled, 3) ADB installed

echo "📱 Getting logs from CarDamageAnalyzer APK..."
echo ""

# Check if device is connected
if ! adb devices | grep -q "device$"; then
    echo "❌ Phone not connected!"
    echo ""
    echo "Make sure:"
    echo "  1. Phone is connected via USB"
    echo "  2. USB Debugging is enabled (Settings → Developer Options)"
    echo "  3. You allowed USB Debugging on phone"
    echo ""
    adb devices
    exit 1
fi

echo "✅ Phone connected!"
echo ""

# Clear old logs first
echo "🧹 Clearing old logs..."
adb logcat -c

echo ""
echo "⚠️  NOW:"
echo "   1. Go to your phone"
echo "   2. Open the Car Damage Analyzer app"
echo "   3. Try to scan (reproduce the failure)"
echo "   4. Come back here and press Enter"
echo ""
read -p "Press Enter after you've reproduced the scan failure..."

# Get logs
timestamp=$(date +%Y%m%d_%H%M%S)
filename="scan_logs_${timestamp}.txt"

echo ""
echo "📋 Collecting logs..."
adb logcat -d > "$filename"

# Also create filtered version with only relevant errors
filtered_filename="scan_errors_${timestamp}.txt"
adb logcat -d | grep -iE "cardamageanalyzer|reactnative|webview|scan|🌐|❌|sync|database|inspection|error|fail" > "$filtered_filename"

echo ""
echo "✅ Logs saved!"
echo "   Full logs: $filename"
echo "   Filtered (errors only): $filtered_filename"
echo ""
echo "📊 Quick summary:"
echo "   WebView Errors: $(grep -ci "WebView.*ERROR\|❌.*WebView" "$filtered_filename" 2>/dev/null || echo 0)"
echo "   Scan Failures: $(grep -ci "scan.*fail\|Scan.*fail" "$filtered_filename" 2>/dev/null || echo 0)"
echo "   Database Errors: $(grep -ci "Database.*error\|NullPointerException" "$filtered_filename" 2>/dev/null || echo 0)"
echo ""












