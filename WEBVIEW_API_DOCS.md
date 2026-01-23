# WebView API Documentation

This guide explains how to build your web app that works inside the Car Damage Analyzer WebView.

## What You Need to Know

The WebView stores **up to 10 photos per inspection** locally on the device. Your job is to:
1. Store images using the WebView bridge
2. Save inspection data with image paths
3. The app handles S3 upload and API calls automatically

## Authentication

**Current:** Uses JWT Bearer token authentication.

**Future:** Will switch to API key authentication. You'll receive an API key to use.

---

## WebView Files

You will receive a folder containing your webview files. Place this entire folder in the assets directory.

### Where to Place the WebView Folder

**Location:**
```
assets/webview/
```

**Instructions:**
1. You will receive a folder with webview files
2. Place the entire folder contents into `assets/webview/` directory
3. The folder should contain `index.html` and all related files (CSS, JS, images, etc.)
4. After placing files, rebuild the app for changes to take effect

---

## How Images Are Stored

When you call `window.AndroidImageStore.saveImage()`:

1. **Image is saved to app-private storage** - No permissions needed
2. **Location:** `{app_documents}/inspections/images/{fileName}`
3. **Format:** Base64 data is decoded and saved as binary file
4. **Returns:** Full local file path (e.g., `/data/user/0/com.app/files/inspections/images/photo123.jpg`)

**Important:** Images are stored permanently on device until inspection is synced. They persist even if app is closed.

---

## How Offline/Session Logic Works

### Storage Flow

1. **Images stored locally** → Saved to device file system
2. **Inspection data stored in SQLite database** → Includes:
   - Registration number
   - Session type (MORNING/EVENING)
   - Client name
   - Image paths (references to local files)
   - Date
   - Sync status (synced = 0 or 1)

### Offline Behavior

- **Works completely offline** - No internet needed to save
- **Data persists** - Stored in SQLite database
- **Sync happens later** - When network available or manual trigger

### Online Sync Process

When online, the app automatically:

1. **For each unsynced inspection:**
   - Reads images from local file paths
   - Gets presigned S3 URL for each image
   - Uploads image binary to S3 using presigned URL
   - Collects all S3 URLs
   - Submits inspection with S3 URLs to API
   - Marks inspection as "synced" in database

2. **Duplicate prevention:**
   - Checks: registration number + session type + date
   - If already synced → Rejects duplicate
   - If not synced → Updates existing record

### Session Types

- **MORNING** and **EVENING** are separate inspections
- Same vehicle can have both on same day
- Each session type creates different inspection record

---

## API Endpoints

### Base URL
```
https://testing.aadybackend.site
```

### Authentication Header
**Current:**
```
Authorization: Bearer <your_jwt_token>
```

**Future:**
```
X-API-Key: <your_api_key>
```

---

## 1. Get S3 Presigned URL

**What it does:** Gets a temporary URL to upload image directly to S3.

**Endpoint:**
```
POST /api/get-upload-url
```

**CURL Command:**
```bash
curl -X POST https://testing.aadybackend.site/api/get-upload-url \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d "fileName=inspection_123_front_door.jpg&contentType=image/jpeg"
```

**Request Body (form-urlencoded):**
- `fileName` - Unique filename for the image
- `contentType` - MIME type (e.g., `image/jpeg` or `image/png`)

**Response:**
```json
{
  "presignedUrl": "https://s3.amazonaws.com/bucket/file.jpg?X-Amz-Algorithm=...",
  "fileKey": "uploads/inspection_123_front_door.jpg",
  "s3Url": "https://s3.amazonaws.com/bucket/uploads/inspection_123_front_door.jpg",
  "expiration": 3600
}
```

**What to do:**
- Use `presignedUrl` to upload image (next step)
- Save `s3Url` to use in inspection submission

---

## 2. Upload Image to S3

**What it does:** Uploads the actual image binary data to S3 using the presigned URL.

**Endpoint:**
```
PUT <presignedUrl>
```

**CURL Command:**
```bash
curl -X PUT "https://s3.amazonaws.com/bucket/file.jpg?X-Amz-Algorithm=..." \
  -H "Content-Type: image/jpeg" \
  --data-binary @image.jpg
```

**Important:**
- Use `PUT` method (not POST)
- Send binary image data (not base64, not JSON)
- Content-Type must match what you requested in presigned URL
- No Authorization header needed (presigned URL has auth in query params)

**Response:**
- Status 200 = Success
- No response body

---

## 3. Submit Inspection

**What it does:** Submits complete inspection with all uploaded image S3 URLs.

**Endpoint:**
```
POST /api/car-inspection/submit
```

**CURL Command:**
```bash
curl -X POST https://testing.aadybackend.site/api/car-inspection/submit \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "registrationNumber": "DL8CAR6251",
    "sessionType": "MORNING",
    "clientName": "SNAPCABS",
    "images": [
      {
        "type": "front_door",
        "imageUrl": "https://s3.amazonaws.com/bucket/uploads/image1.jpg"
      },
      {
        "type": "rear_fender",
        "imageUrl": "https://s3.amazonaws.com/bucket/uploads/image2.jpg"
      }
    ],
    "videoUrl": "",
    "vehicleDetails": {
      "make": "Toyota",
      "model": "Camry"
    }
  }'
```

**Request Body (JSON):**
- `registrationNumber` (string, required) - Vehicle registration number
- `sessionType` (string, required) - `"MORNING"` or `"EVENING"`
- `clientName` (string, required) - Client name
- `images` (array, required) - Array of image objects:
  - `type` (string) - Segment ID (e.g., "front_door", "rear_fender")
  - `imageUrl` (string) - S3 URL from step 2
- `videoUrl` (string, optional) - Can be empty string
- `vehicleDetails` (object, optional):
  - `make` (string) - Vehicle make
  - `model` (string) - Vehicle model

**Response:**
```json
{
  "success": true,
  "inspectionId": 12345,
  "registrationNumber": "DL8CAR6251",
  "status": "pending",
  "createdAt": "2024-01-15T10:30:00Z",
  "completedAt": null,
  "videoUrl": "",
  "videoUploadedAt": ""
}
```

---

## Complete Sync Flow

**What you need to do:**

1. **For each image (up to 10):**
   - Get presigned URL: `POST /api/get-upload-url` with fileName and contentType
   - Upload image: `PUT` to presignedUrl with binary image data
   - Save the s3Url from response

2. **Submit inspection:**
   - `POST /api/car-inspection/submit` with:
     - Registration number
     - Session type (MORNING or EVENING)
     - Client name
     - Array of images with S3 URLs
     - Vehicle details (optional)

**Important Notes:**
- Upload all images first, then submit inspection with all S3 URLs
- If any image upload fails, don't submit inspection
- Session type must be exactly "MORNING" or "EVENING"
- Same registration + session + date = duplicate (will be rejected if already synced)

---

## WebView Bridge Methods

### `window.AndroidImageStore.saveImage(fileName, base64Data, contentType)`

Saves image to device storage. Returns local file path.

### `window.AndroidBridge.savePendingInspection(inspectionDataJson)`

Saves inspection data locally. Returns local inspection ID.

### `window.AndroidBridge.getInspectionStatus(localInspectionId)`

Checks if inspection is synced. Returns status object.

### `window.AndroidBridge.triggerSync()`

Manually triggers sync of pending inspections.

---

## Summary

1. **Images stored locally** in app-private directory (no permissions needed)
2. **Inspection data stored in SQLite** with sync status
3. **Offline works** - Everything saves locally, syncs when online
4. **Sync process:** Get presigned URL → Upload to S3 → Submit inspection
5. **Duplicates prevented** by registration + session + date
6. **Session types:** MORNING and EVENING are separate inspections

Use WebView bridges for automatic offline support, or call API endpoints directly with CURL commands above.
