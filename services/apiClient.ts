import axios, { AxiosInstance } from 'axios';
import { logger } from '../utils/logger';
import { authService } from './authService';

const API_BASE_URL = 'https://testing.aadybackend.site';

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

// Add JWT token to all requests
apiClient.interceptors.request.use(
  async (config) => {
    const token = await authService.getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      logger.log('[API] Request with token, URL:', config.url);
    } else {
      logger.warn('[API] Request without token, URL:', config.url);
    }
    return config;
  },
  (error) => {
    logger.error('[API] Request interceptor error:', error);
    return Promise.reject(error);
  }
);

// Handle 401 errors (token expired)
apiClient.interceptors.response.use(
  (response) => {
    logger.log('[API] Response received:', response.status, response.config.url);
    return response;
  },
  async (error) => {
    logger.error('[API] Response error:', {
      message: error.message,
      code: error.code,
      response: error.response ? {
        status: error.response.status,
        data: error.response.data,
      } : 'No response',
      request: error.request ? 'Request made' : 'No request',
      config: {
        url: error.config?.url,
        method: error.config?.method,
        baseURL: error.config?.baseURL,
      },
    });
    
    if (error.response?.status === 401) {
      // Token expired - sign out user
      logger.error('[API] 401 Unauthorized - Token expired');
      await authService.signOut();
      // Navigation to login will be handled by the app
    }
    return Promise.reject(error);
  }
);

// API Types
export interface PresignedUrlResponse {
  presignedUrl: string;
  fileKey: string;
  s3Url: string;
  expiration: number;
}

export interface CarInspectionRequest {
  registrationNumber: string;
  sessionType: 'MORNING' | 'EVENING';
  clientName: string;
  images: Array<{
    type: string; // segmentId
    imageUrl: string; // S3 URL
  }>;
  videoUrl?: string;
  vehicleDetails?: {
    make: string;
    model: string;
  };
}

export interface CarInspectionResponse {
  success: boolean;
  inspectionId: number;
  registrationNumber: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  videoUrl: string;
  videoUploadedAt: string;
}

