import { router } from 'expo-router';
import { useState } from 'react';

import { ApiError } from '@/api/client';
import { routesApi, type IncidentBody } from '@/api/routes';
import { AppHeader, AppText, Button, FilterChips, Notice, PickerField, Screen, TextField } from '@/components/ui';
import { useRouteSharing } from '@/hooks/routeSharing';
import { useMyRoute } from '@/hooks/useMyRoute';
import { isLiveRoute } from '@/lib/stops';
import { actions } from '@/store/appStore';

/** What can go wrong on the road, and what the driver should expect to happen next. */
const PROBLEMS = {
  'Road is blocked': { kind: 'ROAD_BLOCKAGE', effect: 'The place where your truck is now is marked as blocked, and your route is planned around it.' },
  'I am held up': { kind: 'DELAY', effect: 'Your remaining stops are planned again from when you can move on.' },
  'Truck is nearly full': { kind: 'CAPACITY_THRESHOLD', effect: 'From 90 % full, your route goes to the depot to unload first.' },
  'Truck broke down': { kind: 'VEHICLE_BREAKDOWN', effect: 'Your route ends now. The remaining stops go to another truck, or back on the waiting list.' },
  'Something else': { kind: 'OTHER', effect: 'The office is told. Your route stays the same.' },
} as const;
type Problem = keyof typeof PROBLEMS;
const NAMES = Object.keys(PROBLEMS) as Problem[];

const DELAYS = ['10 min', '20 min', '30 min', '45 min', '60 min'] as const;
const LOADS = ['75 %', '90 %', '100 %'] as const;

/** The collector tells the office about a problem on the road; the route re-plans itself (proposal §5.3.3 step 5, task T16). */
export default function RoadTrouble() {
  const { route } = useMyRoute();
  const { sharing } = useRouteSharing();
  const [problem, setProblem] = useState<Problem>('Road is blocked');
  const [delay, setDelay] = useState<(typeof DELAYS)[number]>('20 min');
  const [load, setLoad] = useState<(typeof LOADS)[number]>('90 %');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [outcome, setOutcome] = useState<string>();

  const { kind, effect } = PROBLEMS[problem];
  const live = isLiveRoute(route);

  function choose(name: string) {
    setProblem(name as Problem);
    setConfirming(false);
    setError(undefined);
    setNoteError(undefined);
  }

  async function send() {
    if (!live) return;
    const text = note.trim();
    if (kind === 'OTHER' && text.length < 3) {
      setNoteError('Describe what happened.');
      return;
    }
    setNoteError(undefined);
    // A breakdown ends the route and cannot be undone, so it takes a second tap.
    if (kind === 'VEHICLE_BREAKDOWN' && !confirming) {
      setConfirming(true);
      return;
    }
    const body: IncidentBody = { kind, ...(text ? { note: text } : {}) };
    if (kind === 'DELAY') body.delayMinutes = parseInt(delay, 10);
    if (kind === 'CAPACITY_THRESHOLD') body.loadPercent = parseInt(load, 10);
    // Without a good reading the server uses the last one it received (up to 10 minutes old).
    if (kind === 'ROAD_BLOCKAGE' && sharing.position) body.location = { latitude: sharing.position.latitude, longitude: sharing.position.longitude };
    setBusy(true);
    setError(undefined);
    try {
      const result = await routesApi.incident(route.id, body);
      setOutcome(result.incident.outcome ?? 'The office has been told.');
      await actions.loadRoute();
    } catch (e) {
      const apiError = e instanceof ApiError ? e : null;
      setError(
        apiError?.field('location')
          ? 'Your phone has not found where you are yet. Wait for GPS, or go outside, then send again.'
          : (apiError?.details[0]?.message ?? apiError?.message ?? 'Could not send. Try again.'),
      );
      setConfirming(false);
      if (apiError?.status === 409) await actions.loadRoute();
    } finally {
      setBusy(false);
    }
  }

  if (outcome) {
    return (
      <Screen>
        <AppHeader title="The office has been told" subtitle={problem} />
        <Notice tone="success" message={outcome} />
        <Button label={kind === 'VEHICLE_BREAKDOWN' ? 'Done' : 'See my route'} onPress={() => router.dismissTo('/collector/route')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader title="Problem on the road" subtitle="Tell the office. Your route changes to fit." />
      {route !== undefined && !live ? <Notice tone="warning" message="You have no active route, so there is nothing to change. Call the office if you need help." /> : null}
      <PickerField label="What happened" placeholder="Select a problem" options={NAMES} value={problem} onChange={choose} />
      {kind === 'DELAY' ? (
        <>
          <AppText variant="label">Held up for about</AppText>
          <FilterChips label="Held up for" options={DELAYS} value={delay} onChange={setDelay} />
        </>
      ) : null}
      {kind === 'CAPACITY_THRESHOLD' ? (
        <>
          <AppText variant="label">How full is the truck</AppText>
          <FilterChips label="How full" options={LOADS} value={load} onChange={setLoad} />
        </>
      ) : null}
      <TextField label={kind === 'OTHER' ? 'Details' : 'Details (optional)'} placeholder="What should the office know?" value={note} onChangeText={setNote} maxLength={250} error={noteError} />
      <AppText variant="caption">{effect}</AppText>
      {kind === 'ROAD_BLOCKAGE' && !sharing.position ? <Notice tone="warning" message={sharing.status === 'error' ? 'Location is off on this phone, so the last place your truck was seen is used.' : 'Your phone is still finding its exact location. Stay near the blocked road.'} /> : null}
      {confirming ? <Notice tone="danger" message="This ends your route and cannot be undone. Tap again to confirm." /> : null}
      {error ? <Notice tone="danger" message={error} /> : null}
      <Button label={confirming ? 'Yes, end my route' : 'Tell the office'} loading={busy} disabled={!live} onPress={send} />
      <Button label="Back to route" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
