import React from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

const dummyHistory = [
  { id: '1', date: '2024-05-01', status: 'Submitted', car: 'Maruti Suzuki Brezza', result: 'Damage detected' },
  { id: '2', date: '2024-04-28', status: 'Submitted', car: 'Hyundai i10', result: 'No damage' },
  { id: '3', date: '2024-04-20', status: 'Submitted', car: 'Tata Nexon', result: 'Damage detected' },
];

export default function HistoryScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Submission History</Text>
      <FlatList
        data={dummyHistory}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.car}>{item.car}</Text>
            <Text style={styles.result}>{item.result}</Text>
            <Text style={styles.date}>{item.date}</Text>
          </View>
        )}
      />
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
  listContent: {
    paddingBottom: 40,
    alignItems: 'center',
  },
  card: {
    width: 320,
    backgroundColor: 'rgba(30,40,60,0.85)',
    borderRadius: 18,
    padding: 20,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(67,206,162,0.10)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
  },
  car: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  result: {
    fontSize: 15,
    color: '#43cea2',
    marginBottom: 2,
  },
  date: {
    fontSize: 13,
    color: '#cbd5e1',
    textAlign: 'right',
  },
}); 