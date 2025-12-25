#!/bin/bash

# WebView Path Converter Script
# Converts absolute paths (/) to relative paths (./) in webview/index.html
# This fixes the blank screen issue when new webview code is added

WEBVIEW_HTML="assets/webview/index.html"


echo "🔧 WebView Path Converter Script"
echo "=================================="
echo ""

# Check if webview HTML file exists
if [ ! -f "$WEBVIEW_HTML" ]; then
    echo "❌ Error: $WEBVIEW_HTML not found!"
    exit 1
fi

echo "📄 Processing: $WEBVIEW_HTML"
echo ""

# Create backup
BACKUP_FILE="${WEBVIEW_HTML}.backup.$(date +%Y%m%d_%H%M%S)"
cp "$WEBVIEW_HTML" "$BACKUP_FILE"
echo "💾 Backup created: $BACKUP_FILE"
echo ""

# Count occurrences before
BEFORE_COUNT=$(grep -o 'href="/\|src="/\|content="/' "$WEBVIEW_HTML" | wc -l | tr -d ' ')

if [ "$BEFORE_COUNT" -eq 0 ]; then
    echo "✅ No absolute paths found. File is already using relative paths."
    rm "$BACKUP_FILE"
    exit 0
fi

echo "🔍 Found $BEFORE_COUNT absolute path(s) to convert"
echo ""

# Convert absolute paths to relative paths
# Replace href="/ with href="./
# Replace src="/ with src="./
# Replace content="/ with content="./
sed -i '' 's|href="/|href="./|g' "$WEBVIEW_HTML"
sed -i '' 's|src="/|src="./|g' "$WEBVIEW_HTML"
sed -i '' 's|content="/|content="./|g' "$WEBVIEW_HTML"

# Verify changes
AFTER_COUNT=$(grep -o 'href="/\|src="/\|content="/' "$WEBVIEW_HTML" | wc -l | tr -d ' ')
RELATIVE_COUNT=$(grep -o 'href="\./\|src="\./\|content="\./' "$WEBVIEW_HTML" | wc -l | tr -d ' ')

echo "✅ Conversion complete!"
echo "   - Absolute paths remaining: $AFTER_COUNT"
echo "   - Relative paths found: $RELATIVE_COUNT"
echo ""

if [ "$AFTER_COUNT" -eq 0 ]; then
    echo "🎉 Success! All paths converted to relative paths."
    echo "   The webview should now work correctly in Android WebView."
else
    echo "⚠️  Warning: Some absolute paths may still exist."
    echo "   Please check the file manually."
fi

echo ""
echo "📝 Next steps:"
echo "   1. Test the webview: npx expo run:android"
echo "   2. If backup is not needed, delete: $BACKUP_FILE"
echo ""
