import { StatusBar } from "expo-status-bar";
import { SafeAreaView, StyleSheet, Text, View } from "react-native";

const colors = {
  bg: "#0a0a0f",
  text: "#ffffff",
  subtle: "#ccc",
  accent: "#4ade80",
};

export default function App() {
  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.center}>
        <Text style={styles.title}>beatrep</Text>
        <Text style={styles.subtitle}>rhythm practice</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: colors.text,
    fontSize: 40,
    fontWeight: "600",
    letterSpacing: 1,
  },
  subtitle: {
    color: colors.subtle,
    fontSize: 16,
    marginTop: 8,
  },
});
