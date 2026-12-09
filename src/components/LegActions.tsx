import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatDate, formatTime } from '../core/format';
import { LegRow } from '../data/legs';
import { hideLeg, joinWithNext, renameLeg } from '../data/legEdit';
import { C, S } from '../theme';
import { Btn } from './Btn';

interface Props {
  /** The trip that was long-pressed, or null when closed. */
  leg: LegRow | null;
  onClose: () => void;
  /** Called after a change was saved, so the list reloads. */
  onChanged: () => void;
  /** Split…: opens the trip on the map, where you pick the spot to split. */
  onSplit: (leg: LegRow) => void;
}

const legTitle = (l: LegRow) =>
  `${formatDate(l.depart_t)} · ${formatTime(l.depart_t)} → ${formatTime(l.arrive_t)}  (${l.from_letter} → ${l.to_letter})`;

/** Long-press menu on a trip in the list: Rename, Join with next, Split…, Delete. */
export function LegActions({ leg, onClose, onChanged, onSplit }: Props) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRenaming(false);
    setName(leg?.name ?? '');
    setBusy(false);
  }, [leg]);

  if (!leg) return null;
  const still = leg.mode === 'still';

  const doJob = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
      onChanged();
      onClose();
    } catch (err) {
      Alert.alert('Not changed', String((err as Error)?.message || err));
      setBusy(false);
    }
  };

  const confirmJoin = () =>
    Alert.alert(
      'Join with the next trip?',
      `The stop at ${leg.to_name ?? leg.to_letter} becomes a pause inside one longer trip. You can split it again later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Join', onPress: () => doJob(() => joinWithNext(leg.trip_id, leg.depart_t)) },
      ]
    );

  const confirmDelete = () =>
    Alert.alert(
      'Delete this trip?',
      'It disappears from the list, totals and exports. The GPS points are kept, so you can bring it back in Setup › Deleted trips.',
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => doJob(() => hideLeg(leg.trip_id, leg.depart_t)) },
      ]
    );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={busy ? undefined : onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <Text style={styles.title} numberOfLines={2}>
            {leg.name ? leg.name : still ? 'Stay (no trip)' : 'Trip'}
          </Text>
          <Text style={styles.sub}>{legTitle(leg)}</Text>

          {renaming ? (
            <View>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Delivery to Shop 2"
                placeholderTextColor={C.muted}
                autoFocus
                maxLength={60}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={() => doJob(() => renameLeg(leg.trip_id, leg.depart_t, name))}
              />
              <Btn
                label="Save name"
                kind="primary"
                busy={busy}
                onPress={() => doJob(() => renameLeg(leg.trip_id, leg.depart_t, name))}
                style={styles.btn}
              />
              {leg.name ? (
                <Btn label="Remove name" busy={busy} onPress={() => doJob(() => renameLeg(leg.trip_id, leg.depart_t, ''))} style={styles.btn} />
              ) : null}
            </View>
          ) : (
            <View>
              <Btn label={leg.name ? 'Rename' : 'Give it a name'} onPress={() => setRenaming(true)} disabled={busy} style={styles.btn} />
              <Btn label="Join with next trip" onPress={confirmJoin} disabled={busy || still} busy={busy} style={styles.btn} />
              <Btn
                label="Split… (opens the map)"
                onPress={() => {
                  onClose();
                  onSplit(leg);
                }}
                disabled={busy || still}
                style={styles.btn}
              />
              <Btn label="Delete" kind="stop" onPress={confirmDelete} disabled={busy} style={styles.btn} />
            </View>
          )}
          <Btn label="Cancel" onPress={onClose} disabled={busy} style={styles.btn} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.card,
    borderTopLeftRadius: S.radius,
    borderTopRightRadius: S.radius,
    padding: S.pad,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderColor: C.line,
  },
  title: { color: C.text, fontSize: 18, fontWeight: '700' },
  sub: { color: C.muted, fontSize: 13, marginTop: 4, marginBottom: 6 },
  input: {
    marginTop: 10,
    color: C.text,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  btn: { marginTop: 10 },
});
