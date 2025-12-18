import * as FileSystem from 'expo-file-system';
import { logger } from '../utils/logger';

export class ImageStorageService {
  private baseDir: string;

  constructor() {
    // Using app-private directory (FileSystem.documentDirectory)
    // ✅ NO STORAGE PERMISSIONS REQUIRED on Android 10+ (API 29+)
    // This directory is private to the app and doesn't require runtime permissions
    this.baseDir = `${FileSystem.documentDirectory}inspections/images/`;
  }

  async saveImage(
    fileName: string,
    base64Data: string,
    contentType: string
  ): Promise<string> {
    try {
      logger.log('💾 ImageStorageService: Saving image', {
        fileName,
        contentType,
        baseDir: this.baseDir,
        dataLength: base64Data?.length || 0,
      });

      // Ensure directory exists
      // No permissions needed - app-private storage is always accessible
      await FileSystem.makeDirectoryAsync(this.baseDir, { intermediates: true });

      // Decode base64
      const base64 = base64Data.startsWith('data:') 
        ? base64Data.split(',')[1] 
        : base64Data;

      // Save file
      const fileUri = `${this.baseDir}${fileName}`;
      logger.log('💾 Writing image to:', fileUri);
      
      await FileSystem.writeAsStringAsync(fileUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      // Verify file was saved
      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      logger.log('✅ Image saved successfully:', {
        uri: fileUri,
        exists: fileInfo.exists,
        size: fileInfo.size,
      });

      return fileUri;
    } catch (error) {
      logger.error('❌ ImageStorageService: Failed to save image:', error);
      throw new Error(`Failed to save image: ${error}`);
    }
  }
}

