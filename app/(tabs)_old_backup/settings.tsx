import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export default function SettingsScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Settings</Text>
      <View style={styles.card}>
        <Text style={styles.placeholder}>Settings coming soon...</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#10141a',
    paddingTop: 40,
    alignItems: 'center',
  },
  title: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#43cea2',
    marginBottom: 18,
    textAlign: 'center',
  },
  card: {
    width: 320,
    backgroundColor: 'rgba(30,40,60,0.85)',
    borderRadius: 18,
    padding: 24,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
    alignItems: 'center',
  },
  placeholder: {
    fontSize: 16,
    color: '#cbd5e1',
    textAlign: 'center',
  },
}); 