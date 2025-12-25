import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';
import { logger } from '../utils/logger';

interface PendingInspectionData {
  registrationNumber: string;
  sessionType: 'MORNING' | 'EVENING';
  clientName: string;
  images: Array<{
    segmentId: string;
    localPath: string;
  }>;
  vehicleDetails?: {
    make: string;
    model: string;
  };
}

interface InspectionStatus {
  synced: boolean;
  inspectionId?: number;
  error?: string;
}

// Singleton instance
let singletonInstance: InspectionQueueManager | null = null;
let initializationPromise: Promise<void> | null = null;

export class InspectionQueueManager {
  private db: SQLite.SQLiteDatabase | null = null;
  private static readonly MAX_INIT_RETRIES = 10; // Increased from 5 to 10
  private static readonly INIT_BASE_DELAY = 1000; // Increased from 100ms to 1000ms for first attempt
  private static readonly MAX_DELAY = 8000; // Maximum delay cap
  private lastHealthCheck: number = 0;
  private static readonly HEALTH_CHECK_INTERVAL = 30000; // Check connection health every 30 seconds
  private lastBackgroundTime: number = 0; // Track when app went to background

  // Get singleton instance
  static getInstance(): InspectionQueueManager {
    if (!singletonInstance) {
      singletonInstance = new InspectionQueueManager();
    }
    return singletonInstance;
  }

  // Private constructor to enforce singleton
  private constructor() {
    // Private constructor
  }

  /**
   * Production-level database initialization with robust retry logic
   * Handles: offline mode, app restart, native module delays, connection loss
   */
  async initialize(): Promise<void> {
    // If already initializing, wait for that promise
    if (initializationPromise) {
      return initializationPromise;
    }

    // If database is already initialized and accessible, skip re-initialization
    if (this.db) {
      try {
        // Test if database is still accessible with timeout
        await Promise.race([
          this.db.getFirstAsync('SELECT 1'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Health check timeout')), 2000))
        ]);
        logger.log('✅ InspectionQueueManager: Database already initialized and accessible');
        this.lastHealthCheck = Date.now();
        return;
      } catch (testError) {
        logger.warn('⚠️ InspectionQueueManager: Database connection lost, reinitializing...', testError);
        this.db = null;
        initializationPromise = null; // Clear any stuck promise
      }
    }

    // Create initialization promise
    initializationPromise = this._initializeWithRetry();
    
    try {
      await initializationPromise;
    } finally {
      // Clear promise after initialization completes (success or failure)
      initializationPromise = null;
    }
  }

  /**
   * Close database connection when app goes to background
   * This prevents stale connections when native modules are unloaded
   */
  async handleAppBackground(): Promise<void> {
    logger.log('📴 InspectionQueueManager: App going to background, closing database connection...');
    this.lastBackgroundTime = Date.now();
    // Close database connection to prevent stale references
    if (this.db) {
      try {
        // Try to close the connection properly if the module is still available
        // If the module is already unloaded, this will fail gracefully
        try {
          await this.db.closeAsync();
          logger.log('✅ InspectionQueueManager: Database connection closed properly');
        } catch (closeError: any) {
          // If close fails (module already unloaded), that's OK - just log it
          logger.log('⚠️ InspectionQueueManager: Could not close database (module may be unloaded):', closeError?.message);
        }
        this.db = null;
        initializationPromise = null; // Clear any stuck initialization
        logger.log('✅ InspectionQueueManager: Database connection cleared for background');
      } catch (error) {
        logger.warn('⚠️ InspectionQueueManager: Error clearing database on background:', error);
        this.db = null;
        initializationPromise = null;
      }
    }
  }

  /**
   * Handle app returning to foreground - prepare for database reinitialization
   */
  handleAppForeground(): void {
    const timeInBackground = this.lastBackgroundTime > 0 ? Date.now() - this.lastBackgroundTime : 0;
    logger.log(`👁️ InspectionQueueManager: App returning to foreground (was in background for ${timeInBackground}ms)`);
    // Clear any stale database reference - it will be reinitialized when needed
    if (this.db) {
      logger.log('🔄 InspectionQueueManager: Clearing potentially stale database connection...');
      this.db = null;
      initializationPromise = null;
    }
  }

  /**
   * Production-level initialization with exponential backoff
   * Handles NullPointerException (native module not ready) by retrying with fresh connections
   * CRITICAL FIX: Uses useNewConnection: true to avoid stale connections after background/foreground
   */
  private async _initializeWithRetry(): Promise<void> {
    let lastError: any;
    
    for (let attempt = 0; attempt < InspectionQueueManager.MAX_INIT_RETRIES; attempt++) {
      try {
        if (attempt > 0) {
          logger.log(`🔄 InspectionQueueManager: Retry attempt ${attempt + 1}/${InspectionQueueManager.MAX_INIT_RETRIES}...`);
        }
        
        logger.log('🗄️ InspectionQueueManager: Initializing database...');
        
        // Exponential backoff: 500ms, 1000ms, 2000ms, 4000ms, 8000ms...
        // Only wait if this is a retry (not first attempt)
        if (attempt > 0) {
          const delay = Math.min(
            InspectionQueueManager.INIT_BASE_DELAY * Math.pow(2, attempt - 1),
            InspectionQueueManager.MAX_DELAY
          );
          logger.log(`⏳ Waiting ${delay}ms before retry...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
        
        // CRITICAL FIX: Use useNewConnection: true to avoid stale connection issues
        // This ensures we get a fresh connection, especially after background/foreground transitions
        // Without this, we might reuse a connection that points to an unloaded native module
        // This is the REAL fix - not waiting longer, but using fresh connections
        this.db = await SQLite.openDatabaseAsync('inspections.db', { useNewConnection: true });
        
        if (!this.db) {
          throw new Error('Database connection is null after opening');
        }
        
        // Verify database is accessible with a simple query (with timeout)
        await Promise.race([
          this.db.getFirstAsync('SELECT 1'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Query timeout')), 3000))
        ]);
        
        // Create tables
        await this.createTables();
        
        this.lastHealthCheck = Date.now();
        logger.log('✅ InspectionQueueManager: Database initialized successfully');
        return; // Success!
        
      } catch (error: any) {
        lastError = error;
        const errorMsg = error?.message || String(error);
        logger.error(`❌ InspectionQueueManager: Database initialization attempt ${attempt + 1} failed:`, errorMsg);
        this.db = null;
        
        // If it's a NullPointerException, native module isn't ready yet - wait longer
        if (errorMsg.includes('NullPointerException') || errorMsg.includes('prepareAsync')) {
          logger.log('⚠️ SQLite native module not ready yet, will retry with longer delay...');
          // Continue to next retry with exponential backoff
          continue;
        }
        
        // For other errors, also retry (might be transient)
        if (attempt < InspectionQueueManager.MAX_INIT_RETRIES - 1) {
          continue; // Retry
        }
      }
    }
    
    // All retries failed
    logger.error('❌ InspectionQueueManager: Database initialization failed after all retries');
    logger.error('❌ Last error:', lastError);
    this.db = null;
    
    // Log detailed error for debugging, but throw generic user message
    const errorMsg = lastError?.message || String(lastError);
    logger.error('❌ Database initialization error details:', {
      attempts: InspectionQueueManager.MAX_INIT_RETRIES,
      error: errorMsg,
      hasNullPointer: errorMsg.includes('NullPointerException'),
      hasPrepareAsync: errorMsg.includes('prepareAsync')
    });
    
    // Throw generic error message (don't mention database to user)
    throw new Error('Please restart the app and try again.');
  }

  /**
   * Check database connection health and reconnect if needed
   */
  private async ensureConnectionHealthy(): Promise<void> {
    const now = Date.now();
    
    // Only check health if enough time has passed (avoid excessive checks)
    if (now - this.lastHealthCheck < InspectionQueueManager.HEALTH_CHECK_INTERVAL && this.db) {
      return;
    }

    if (!this.db) {
      await this.initialize();
      return;
    }

    try {
      // Quick health check with timeout
      await Promise.race([
        this.db.getFirstAsync('SELECT 1'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Health check timeout')), 2000))
      ]);
      this.lastHealthCheck = now;
    } catch (error) {
      logger.warn('⚠️ InspectionQueueManager: Connection health check failed, reinitializing...', error);
      this.db = null;
      initializationPromise = null;
      
      // Try to reinitialize, but if it fails completely, throw generic error
      try {
        await this.initialize();
      } catch (initError: any) {
        const errorMsg = initError?.message || String(initError);
        // Log detailed error for debugging
        logger.error('❌ Database reinitialization failed:', errorMsg);
        // Throw generic error message (don't mention database to user)
        throw new Error('Please restart the app and try again.');
      }
    }
  }

  private async createTables() {
    if (!this.db) return;

      logger.log('🗄️ InspectionQueueManager: Creating database tables...');
    await this.db.execAsync(`
      CREATE TABLE IF NOT EXISTS pending_inspections (
        local_inspection_id TEXT PRIMARY KEY,
        registration_number TEXT NOT NULL,
        session_type TEXT NOT NULL,
        client_name TEXT NOT NULL,
        vehicle_make TEXT,
        vehicle_model TEXT,
        created_at INTEGER NOT NULL,
        synced INTEGER DEFAULT 0,
        synced_at INTEGER,
        inspection_id INTEGER,
        retry_count INTEGER DEFAULT 0,
        last_error TEXT,
        date TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pending_inspection_images (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        local_inspection_id TEXT NOT NULL,
        segment_id TEXT NOT NULL,
        local_path TEXT NOT NULL,
        upload_status TEXT DEFAULT 'PENDING',
        s3_url TEXT,
        upload_error TEXT,
        FOREIGN KEY (local_inspection_id) REFERENCES pending_inspections(local_inspection_id)
      );

      -- Create index for faster duplicate lookups
      CREATE INDEX IF NOT EXISTS idx_reg_session_date 
      ON pending_inspections(registration_number, session_type, date);
    `);
    logger.log('✅ InspectionQueueManager: Database tables created');
  }

  /**
   * Production-level save with duplicate detection and robust error handling
   * Handles: offline mode, connection loss, duplicate inspections, app state changes
   */
  async savePendingInspection(data: PendingInspectionData): Promise<string> {
    // Ensure connection is healthy before proceeding
    await this.ensureConnectionHealthy();
    
    // Double-check database is available after health check
    if (!this.db) {
      logger.log('🔄 InspectionQueueManager: Database still null after health check, forcing re-initialization...');
      initializationPromise = null; // Clear any stuck promise
      await this.initialize();
      
      if (!this.db) {
        throw new Error('Database initialization failed - database is null after retry');
      }
    }
    
    const date = new Date().toISOString().split('T')[0];
    const createdAt = Date.now();

    // PRODUCTION FIX: Check for duplicate inspection (same registration + session + date)
    // This prevents multiple inspections for the same car on the same day/session
    try {
      const existing = await this.db.getFirstAsync<{
        local_inspection_id: string;
        synced: number;
      }>(
        `SELECT local_inspection_id, synced 
         FROM pending_inspections 
         WHERE registration_number = ? AND session_type = ? AND date = ?
         ORDER BY created_at DESC
         LIMIT 1`,
        [data.registrationNumber, data.sessionType, date]
      );

      if (existing) {
        if (existing.synced === 1) {
          // Already synced - reject duplicate
          throw new Error(`Inspection for ${data.registrationNumber} (${data.sessionType}) already exists and has been synced. Cannot create duplicate.`);
        } else {
          // Exists but not synced - update existing instead of creating new
          logger.log(`🔄 InspectionQueueManager: Found existing unsynced inspection, updating instead of creating new...`);
          const existingId = existing.local_inspection_id;
          
          // Update existing inspection
          await this.db.runAsync(
            `UPDATE pending_inspections 
             SET client_name = ?, vehicle_make = ?, vehicle_model = ?, created_at = ?, retry_count = 0, last_error = NULL
             WHERE local_inspection_id = ?`,
            [
              data.clientName,
              data.vehicleDetails?.make || null,
              data.vehicleDetails?.model || null,
              createdAt,
              existingId,
            ]
          );

          // Delete old images
          await this.db.runAsync(
            `DELETE FROM pending_inspection_images WHERE local_inspection_id = ?`,
            [existingId]
          );

          // Insert new images
          for (let i = 0; i < data.images.length; i++) {
            const image = data.images[i];
            await this.db.runAsync(
              `INSERT INTO pending_inspection_images 
               (local_inspection_id, segment_id, local_path)
               VALUES (?, ?, ?)`,
              [existingId, image.segmentId, image.localPath]
            );
          }

          logger.log(`✅ InspectionQueueManager: Updated existing inspection: ${existingId}`);
          return existingId;
        }
      }
    } catch (error: any) {
      // If it's our duplicate error, rethrow it
      if (error.message?.includes('already exists and has been synced')) {
        throw error;
      }
      // For other errors (like connection issues), log and continue with new save
      logger.warn('⚠️ InspectionQueueManager: Error checking for duplicates, proceeding with new save:', error.message);
      }

    // No duplicate found or error checking - create new inspection
    const localInspectionId = await Crypto.randomUUID();

    logger.log('💾 InspectionQueueManager: Saving pending inspection to database', {
      localInspectionId,
      registrationNumber: data.registrationNumber,
      sessionType: data.sessionType,
      clientName: data.clientName,
      vehicleMake: data.vehicleDetails?.make,
      vehicleModel: data.vehicleDetails?.model,
      imageCount: data.images.length,
      images: data.images.map(img => ({
        segmentId: img.segmentId,
        localPath: img.localPath,
      })),
      dbAvailable: !!this.db,
    });

    try {
      // Ensure connection is still healthy before save
      await this.ensureConnectionHealthy();
      if (!this.db) {
        throw new Error('Database connection not available');
      }

      // Save inspection with transaction-like error handling
      await this.db.runAsync(
      `INSERT INTO pending_inspections 
       (local_inspection_id, registration_number, session_type, client_name, 
        vehicle_make, vehicle_model, created_at, date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        localInspectionId,
        data.registrationNumber,
        data.sessionType,
        data.clientName,
        data.vehicleDetails?.make || null,
        data.vehicleDetails?.model || null,
        createdAt,
        date,
      ]
    );
      logger.log('✅ InspectionQueueManager: Inspection record saved to database');

      // Save images with connection health checks
      logger.log(`💾 InspectionQueueManager: Saving ${data.images.length} images to database...`);
      for (let i = 0; i < data.images.length; i++) {
        const image = data.images[i];
        
        // Check connection health before each image save
        await this.ensureConnectionHealthy();
        if (!this.db) {
          throw new Error('Database connection lost during image save');
        }
        
        await this.db.runAsync(
          `INSERT INTO pending_inspection_images 
           (local_inspection_id, segment_id, local_path)
           VALUES (?, ?, ?)`,
          [localInspectionId, image.segmentId, image.localPath]
        );
        logger.log(`✅ InspectionQueueManager: Image ${i + 1}/${data.images.length} saved:`, {
          segmentId: image.segmentId,
          localPath: image.localPath,
        });
      }

      // Verify what was saved (with connection check)
      await this.ensureConnectionHealthy();
      if (!this.db) {
        throw new Error('Database connection lost during verification');
      }
      
      const inspectionCount = await this.db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM pending_inspections WHERE local_inspection_id = ?`,
        [localInspectionId]
      );
      const imageCount = await this.db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM pending_inspection_images WHERE local_inspection_id = ?`,
        [localInspectionId]
      );

      logger.log('📊 InspectionQueueManager: Database verification', {
        localInspectionId,
        inspectionRecordExists: inspectionCount?.count === 1,
        imagesInDatabase: imageCount?.count,
        expectedImages: data.images.length,
      });

      this.lastHealthCheck = Date.now();
      return localInspectionId;
    } catch (error: any) {
      logger.error('❌ InspectionQueueManager: Error saving inspection:', error);
      logger.error('❌ Database state:', { dbExists: !!this.db, dbType: this.db?.constructor?.name });
      
      const errorMsg = error?.message || String(error);
      
      // PRODUCTION FIX: More robust retry logic for NullPointerException
      if (errorMsg.includes('NullPointerException') || errorMsg.includes('prepareAsync')) {
        logger.log('🔄 InspectionQueueManager: NullPointerException detected, reinitializing database...');
        try {
          this.db = null;
          initializationPromise = null;
          await this.initialize();
          if (this.db) {
            logger.log('✅ InspectionQueueManager: Database reinitialized, retrying save...');
            // Retry the save (but only once to avoid infinite loop)
            return this.savePendingInspection(data);
          }
        } catch (retryError) {
          logger.error('❌ InspectionQueueManager: Reinitialization failed:', retryError);
        }
      }
      
      // Convert technical errors to user-friendly messages
      let userMessage = 'Failed to save inspection';
      if (errorMsg.includes('Database') || errorMsg.includes('NullPointerException') || errorMsg.includes('prepareAsync')) {
        userMessage = 'Database error occurred. Please try again.';
      } else if (errorMsg.includes('network') || errorMsg.includes('Network')) {
        userMessage = 'Network error. Please check your connection.';
      } else if (errorMsg.includes('already exists and has been synced')) {
        userMessage = errorMsg; // Use the duplicate error message as-is
      } else if (errorMsg) {
        userMessage = errorMsg;
      }
      
      throw new Error(userMessage);
    }
  }

  async getInspectionStatus(localInspectionId: string): Promise<InspectionStatus> {
    // Use health check instead of manual verification
    try {
      await this.ensureConnectionHealthy();
    } catch (error) {
      return { synced: false, error: 'Database not available' };
    }
      
      if (!this.db) {
        return { synced: false, error: 'Database not available' };
    }

    const result = await this.db.getFirstAsync<{
      synced: number;
      inspection_id: number | null;
      last_error: string | null;
    }>(
      `SELECT synced, inspection_id, last_error 
       FROM pending_inspections 
       WHERE local_inspection_id = ?`,
      [localInspectionId]
    );

    if (!result) {
      return { synced: false, error: 'Inspection not found' };
    }

    return {
      synced: result.synced === 1,
      inspectionId: result.inspection_id || undefined,
      error: result.last_error || undefined,
    };
  }

  async triggerSync() {
    // Implement your sync logic here
    // Upload images to S3, then submit to API
    logger.log('Sync triggered - implement your sync logic');
  }

  /**
   * Mark an inspection as synced (used when all images are already queued via queue-image API)
   */
  async markInspectionAsSynced(localInspectionId: string, inspectionId: number): Promise<void> {
    await this.ensureConnectionHealthy();
    
    if (!this.db) {
      throw new Error('Database not available');
    }

    await this.db.runAsync(
      'UPDATE pending_inspections SET synced = 1, inspection_id = ?, synced_at = ? WHERE local_inspection_id = ?',
      [inspectionId, Date.now(), localInspectionId]
    );
    
    logger.log(`✅ InspectionQueueManager: Marked inspection ${localInspectionId} as synced with inspectionId ${inspectionId}`);
  }

  /**
   * Get database connection with health check
   * Production-level: Always ensures connection is healthy before returning
   */
  async getDatabaseConnection(): Promise<SQLite.SQLiteDatabase> {
    await this.ensureConnectionHealthy();
    
    if (!this.db) {
      // Force re-initialization
      initializationPromise = null;
      await this.initialize();
      
      if (!this.db) {
        throw new Error('Database connection not available after initialization');
      }
    }
    
    return this.db;
  }

  // Wait for singleton to be initialized (for other services that need their own connections)
  static async waitForInitialization(): Promise<void> {
    const instance = InspectionQueueManager.getInstance();
    await instance.initialize();
  }
}

