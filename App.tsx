import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CalibrateScreen } from "./src/screens/CalibrateScreen";
import { GameScreen, type SessionSummary } from "./src/screens/GameScreen";
import { MenuScreen } from "./src/screens/MenuScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { SummaryScreen } from "./src/screens/SummaryScreen";
import { useSettings } from "./src/settings";
import { C } from "./src/ui";

type Screen =
  | { name: "menu" }
  | { name: "settings" }
  | { name: "calibrate" }
  | { name: "game"; run: number }
  | { name: "summary"; summary: SessionSummary };

export default function App() {
  const { settings, update, loaded } = useSettings();
  const [screen, setScreen] = useState<Screen>({ name: "menu" });
  const [run, setRun] = useState(0);

  const startGame = () => {
    setRun(run + 1);
    setScreen({ name: "game", run: run + 1 });
  };

  let body = null;
  if (loaded) {
    switch (screen.name) {
      case "menu":
        body = (
          <MenuScreen
            settings={settings}
            onChange={update}
            onStart={startGame}
            onSettings={() => setScreen({ name: "settings" })}
          />
        );
        break;
      case "settings":
        body = (
          <SettingsScreen
            settings={settings}
            onChange={update}
            onDone={() => setScreen({ name: "menu" })}
            onCalibrate={() => setScreen({ name: "calibrate" })}
          />
        );
        break;
      case "calibrate":
        body = (
          <CalibrateScreen
            bpm={settings.bpm}
            onSave={(tapOffsetMs) => {
              update({ tapOffsetMs });
              setScreen({ name: "settings" });
            }}
            onCancel={() => setScreen({ name: "settings" })}
          />
        );
        break;
      case "game":
        body = (
          <GameScreen
            key={screen.run}
            settings={settings}
            onExit={(summary) => setScreen(summary ? { name: "summary", summary } : { name: "menu" })}
          />
        );
        break;
      case "summary":
        body = <SummaryScreen summary={screen.summary} onAgain={startGame} onMenu={() => setScreen({ name: "menu" })} />;
        break;
    }
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: C.bg }}>{body}</View>
    </SafeAreaProvider>
  );
}
