import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Card, Chip, HelperText, Text } from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import {
  AttendanceDocSchema,
  EmployeeDocSchema,
  attendanceColor,
  attendanceDateKey,
  type AttendanceDoc,
  type AttendanceStatus,
  type EmployeeDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { markAttendance } from "@/lib/recordAttendance";

const SELF_STATUSES: ReadonlyArray<AttendanceStatus> = ["present", "half-day"];

/**
 * Embeddable card for pickup / plant role users to mark their own daily
 * attendance. Only renders when an EmployeeDoc has linkedUid == caller.uid;
 * otherwise stays hidden (keeps non-employee users' home clean).
 *
 * Only `present` / `half-day` are allowed via self check-in — `absent` /
 * `leave` must be marked by the plant manager or admin to prevent
 * employees from rubber-stamping themselves out without supervision.
 */
export function SelfCheckInCard() {
  const profile = useSession((s) => s.profile);
  const uid = profile?.uid;

  const [employee, setEmployee] = useState<EmployeeDoc | null>(null);
  const [todayDoc, setTodayDoc] = useState<AttendanceDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = useMemo(() => attendanceDateKey(), []);

  useEffect(() => {
    if (!uid) {
      setEmployee(null);
      return;
    }
    const unsub = firestore()
      .collection("employees")
      .where("linkedUid", "==", uid)
      .where("isActive", "==", true)
      .limit(1)
      .onSnapshot(
        (snap) => {
          if (snap.empty) {
            setEmployee(null);
            return;
          }
          const parsed = EmployeeDocSchema.safeParse(snap.docs[0]!.data());
          setEmployee(parsed.success ? parsed.data : null);
        },
        () => setEmployee(null),
      );
    return unsub;
  }, [uid]);

  useEffect(() => {
    if (!employee) {
      setTodayDoc(null);
      return;
    }
    const unsub = firestore()
      .doc(`employees/${employee.employeeId}/attendance/${today}`)
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            setTodayDoc(null);
            return;
          }
          const parsed = AttendanceDocSchema.safeParse(snap.data());
          setTodayDoc(parsed.success ? parsed.data : null);
        },
        () => setTodayDoc(null),
      );
    return unsub;
  }, [employee, today]);

  const mark = async (status: AttendanceStatus) => {
    if (!uid || !employee) return;
    setBusy(true);
    setError(null);
    try {
      await markAttendance({
        employeeId: employee.employeeId,
        status,
        markedBy: uid,
        markedByRole: "self",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!employee) return null;

  return (
    <Card>
      <Card.Title
        title="My attendance"
        subtitle={`${today} · ${employee.role.replace(/_/g, " ")}`}
        right={() =>
          todayDoc ? (
            <View style={{ paddingRight: 16 }}>
              <Chip
                compact
                style={{ backgroundColor: attendanceColor(todayDoc.status) + "22" }}
                textStyle={{ color: attendanceColor(todayDoc.status), fontWeight: "700" }}
              >
                {todayDoc.status}
              </Chip>
            </View>
          ) : null
        }
      />
      <Card.Content style={{ gap: 8 }}>
        {todayDoc ? (
          <Text variant="bodySmall" style={styles.muted}>
            Mark{" "}
            {todayDoc.markedByRole === "self"
              ? "by yourself"
              : `by ${todayDoc.markedByRole}`}{" "}
            at {new Date(todayDoc.markedAt).toLocaleTimeString()}.
          </Text>
        ) : (
          <Text variant="bodySmall" style={styles.muted}>
            Aaj abhi tak mark nahi kiya. Niche se status chunke check-in karein.
          </Text>
        )}
        <View style={styles.chips}>
          {SELF_STATUSES.map((s) => {
            const selected = todayDoc?.status === s;
            return (
              <Button
                key={s}
                mode={selected ? "contained" : "outlined"}
                icon={s === "present" ? "check-bold" : "circle-half-full"}
                onPress={() => mark(s)}
                disabled={busy}
                buttonColor={selected ? attendanceColor(s) : undefined}
              >
                {s === "present" ? "Present" : "Half-day"}
              </Button>
            );
          })}
        </View>
        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}
        <Text variant="bodySmall" style={styles.muted}>
          Absent / Leave manager mark karega.
        </Text>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  muted: { opacity: 0.65 },
});
