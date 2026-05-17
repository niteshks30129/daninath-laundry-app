// RN Firebase v22 introduced a tree of deprecation warnings for the
// namespaced API (`auth()`, `firestore()`, `.useEmulator(...)`, etc.).
// They flood LogBox in dev and don't change behaviour. Silence them so
// the dev overlay stays useful for real errors. Remove this flag once
// the codebase migrates to the modular API (`getAuth()`, `getFirestore()`).
// Must run before any RN Firebase import is evaluated, so it sits at the
// very top of App.tsx (the entry that drags in everything else).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS = true;

import React from "react";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PaperProvider, MD3LightTheme } from "react-native-paper";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NavigationContainer } from "@react-navigation/native";

import { configureFirebase } from "@/config/firebase";
import { RootNavigator } from "@/navigation/RootNavigator";
import { AuthListener } from "@/auth/AuthListener";
import { RateCardListener } from "@/store/RateCardListener";
import { OrgProfileListener } from "@/store/OrgProfileListener";
import { initSentry } from "@/lib/sentry";
import { initAppCheck } from "@/lib/appCheck";

// Order matters: App Check needs to attach to the Firebase app instance
// before any Firestore/Auth call. configureFirebase is the first thing
// to issue real Firebase reads, so we run App Check + Sentry before it.
initSentry();
void initAppCheck();
configureFirebase();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

const theme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: "#1E88E5",
    secondary: "#00897B",
  },
};

export default function App() {
  return (
    <SafeAreaProvider>
      <PaperProvider theme={theme}>
        <QueryClientProvider client={queryClient}>
          <AuthListener>
            <RateCardListener>
              <OrgProfileListener>
                <NavigationContainer>
                  <RootNavigator />
                </NavigationContainer>
              </OrgProfileListener>
            </RateCardListener>
          </AuthListener>
          <StatusBar style="auto" />
        </QueryClientProvider>
      </PaperProvider>
    </SafeAreaProvider>
  );
}
