import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { OutfitBuilder } from '@/components/outfit-builder';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { isWorking, problem, useJobs } from '@/lib/jobs';
import { useSaved } from '@/lib/saved';
import { useSession } from '@/lib/session';
import { colors } from '@/theme';

/** The outfit on the person's body. Before there is a body, the first step towards one. */
export default function Home() {
  const { session } = useSession();
  const user = session!.user.id;
  const jobs = useJobs(user);
  const finished = jobs.jobs?.filter((job) => !isWorking(job)).map((job) => job.id).join() ?? 'loading';
  const store = useSaved(user, finished);
  if (store.saved?.avatar) return <OutfitBuilder user={user} jobs={jobs} store={store} />;

  const bodyJob = jobs.jobs?.find((job) => job.kind === 'avatar');
  const building = bodyJob !== undefined && bodyJob.status !== 'failed';
  return (
    <Screen>
      <View style={styles.top}>
        <Text kind="title">Miru</Text>
        <Button kind="plain" label="Account" onPress={() => router.push('/account')} />
      </View>
      {jobs.offline ? <Text kind="error">We can&apos;t reach Miru. We&apos;ll keep trying.</Text> : null}
      {jobs.offline ? <Button kind="outlined" label="Try now" onPress={jobs.refresh} /> : null}
      {!store.saved && !jobs.offline ? <ActivityIndicator color={colors.accent} /> : null}
      {store.saved && building ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.words}>Building your body. This takes a few seconds.</Text>
        </View>
      ) : null}
      {bodyJob?.status === 'failed' ? <Text kind="error">{problem(bodyJob)}</Text> : null}
      {store.saved && !building ? (
        <>
          {bodyJob ? null : <Text>Start with your measurements. We&apos;ll build a 3D body to put outfits on.</Text>}
          <Button label={bodyJob ? 'Check measurements' : 'Add measurements'} onPress={() => router.push('/measurements')} />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 64 },
  words: { flex: 1 },
});
