import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { authService } from '../../services/authService';

export default function LogoutScreen() {
  const router = useRouter();
  useEffect(() => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => router.replace('/') },
        { 
          text: 'Logout', 
          style: 'destructive', 
          onPress: async () => {
            try {
              await authService.signOut();
              router.replace('/login');
            } catch (error) {
              console.error('[Logout] Error:', error);
              router.replace('/login');
            }
          }
        },
      ]
    );
  }, []);
  return null;
} 