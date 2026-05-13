import React, { useCallback, useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Text,
} from "react-native-paper";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { NotificationDocSchema, type NotificationDoc } from "@laundry/shared";
import { useSession } from "@/store/session";

interface Props {
  /** Called with the invoiceId when a notification card is tapped. */
  onOpenInvoice?: (invoiceId: string) => void;
}

/**
 * Lists the current user's notifications in reverse-chronological order.
 * Tapping an item marks it read and (if the item is invoice-scoped) calls
 * onOpenInvoice. "Mark all read" updates the lot in parallel.
 */
export function NotificationsListScreen({ onOpenInvoice }: Props) {
  const uid = useSession((s) => s.uid);

  const [rows, setRows] = useState<NotificationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setLoading(false);
      return;
    }
    const unsub = firestore()
      .collection(`notifications/${uid}/items`)
      .orderBy("at", "desc")
      .limit(100)
      .onSnapshot(
        (snap) => {
          setRows(
            snap.docs
              .map(toDoc)
              .filter((d): d is NotificationDoc => d != null)
          );
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        }
      );
    return unsub;
  }, [uid]);

  const markRead = useCallback(
    async (notif: NotificationDoc) => {
      if (!uid) return;
      try {
        await firestore()
          .doc(`notifications/${uid}/items/${notif.notificationId}`)
          .update({ isRead: true, readAt: Date.now() });
      } catch {
        // ignore — list will re-sync via the snapshot listener anyway
      }
    },
    [uid]
  );

  const onTap = useCallback(
    (notif: NotificationDoc) => {
      if (!notif.isRead) {
        // Fire-and-forget mark-read so the user doesn't wait for the write.
        void markRead(notif);
      }
      if (notif.invoiceId && onOpenInvoice) {
        onOpenInvoice(notif.invoiceId);
      }
    },
    [markRead, onOpenInvoice]
  );

  const onMarkAllRead = useCallback(async () => {
    if (!uid) return;
    const unread = rows.filter((r) => !r.isRead);
    if (unread.length === 0) return;
    await Promise.all(
      unread.map((n) =>
        firestore()
          .doc(`notifications/${uid}/items/${n.notificationId}`)
          .update({ isRead: true, readAt: Date.now() })
          .catch(() => undefined)
      )
    );
  }, [rows, uid]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  const unreadCount = rows.filter((r) => !r.isRead).length;

  return (
    <View style={styles.flex}>
      <FlatList
        data={rows}
        keyExtractor={(n) => n.notificationId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          unreadCount > 0 ? (
            <View style={styles.headerRow}>
              <Text variant="bodySmall" style={styles.muted}>
                {unreadCount} unread
              </Text>
              <Button compact mode="text" onPress={onMarkAllRead}>
                Mark all read
              </Button>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ?? "No notifications yet. We'll let you know when something happens."}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card
            style={[styles.row, !item.isRead && styles.unread]}
            onPress={() => onTap(item)}
          >
            <Card.Title
              title={item.title}
              subtitle={new Date(item.at).toLocaleString()}
            />
            <Card.Content style={{ gap: 6 }}>
              <Text>{item.body}</Text>
              {item.invoiceNumber || item.toStatus ? (
                <View style={styles.chipRow}>
                  {item.invoiceNumber ? (
                    <Chip compact icon="receipt">
                      {item.invoiceNumber}
                    </Chip>
                  ) : null}
                  {item.toStatus ? (
                    <Chip compact>{item.toStatus}</Chip>
                  ) : null}
                </View>
              ) : null}
            </Card.Content>
          </Card>
        )}
      />
    </View>
  );
}

function toDoc(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): NotificationDoc | null {
  // Normalize older docs that may have been written without a notificationId
  // by accepting the doc.id as a fallback so we don't drop anything.
  const data = { notificationId: doc.id, ...doc.data() };
  const parsed = NotificationDocSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12, paddingBottom: 48 },
  row: {},
  unread: { borderLeftWidth: 4, borderLeftColor: "#1976D2" },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  muted: { opacity: 0.7 },
});
