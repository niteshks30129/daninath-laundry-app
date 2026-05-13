import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Badge, IconButton } from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import { useSession } from "@/store/session";

interface Props {
  onPress: () => void;
}

/**
 * Header-right bell with an unread-count badge. Subscribes to
 * /notifications/{uid}/items where isRead==false. The badge updates live
 * as transitions on other devices fan notifications back here.
 *
 * We deliberately only listen to the unread slice — the rules permit a
 * recipient to read their own items, and the cardinality is bounded by
 * (orders the user is involved in) × (transitions per order) so a single
 * listener is cheap.
 */
export function NotificationBell({ onPress }: Props) {
  const uid = useSession((s) => s.uid);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!uid) {
      setUnread(0);
      return;
    }
    const unsub = firestore()
      .collection(`notifications/${uid}/items`)
      .where("isRead", "==", false)
      .onSnapshot(
        (snap) => setUnread(snap.size),
        () => setUnread(0)
      );
    return unsub;
  }, [uid]);

  if (!uid) return null;
  return (
    <View style={styles.wrap}>
      <IconButton icon="bell-outline" onPress={onPress} />
      {unread > 0 ? (
        <Badge size={18} style={styles.badge}>
          {unread > 99 ? "99+" : unread}
        </Badge>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "relative", justifyContent: "center" },
  badge: { position: "absolute", top: 2, right: 2 },
});
