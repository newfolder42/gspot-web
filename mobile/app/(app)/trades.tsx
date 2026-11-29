import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TradeRecord } from '@/components/trade/TradeRecord';
import { KeyboardScrollView } from '@/components/ui/KeyboardScrollView';
import { Colors, useTheme } from '@/constants/colors';
import { useLayout } from '@/lib/layout';
import { tradesApi } from '@/lib/trades';
import {
  REVIEW_REFUSAL_LABELS,
  TRADE_REJECT_REASON_MAX,
  type ReviewDecision,
  type TradeRecordType,
} from '@/types/trade';

/** Mirrors web src/components/trade/trade-lists.tsx. */

/** How often a waiting list asks again while the screen is up. */
const REFRESH_MS = 30_000;

type Tab = 'mine' | 'approvals';

/** The approver's side of one request: accept, or reject with an optional reason. */
function ReviewButtons({
  record,
  busy,
  onReview,
}: {
  record: TradeRecordType;
  busy: boolean;
  onReview: (decision: ReviewDecision, reason?: string) => void;
}) {
  const theme = useTheme();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const approve = () =>
    Alert.alert(
      `კოდი ${record.code}`,
      'შეადარე კოდი. დადასტურების შემდეგ ნივთები ჩამოეჭრება და გაუქმება ვეღარ მოხდება.',
      [
        { text: 'უკან', style: 'cancel' },
        { text: 'ვადასტურებ', onPress: () => onReview('approve') },
      ]
    );

  if (rejecting) {
    return (
      <View className="gap-2">
        <TextInput
          disableFullscreenUI
          value={reason}
          onChangeText={setReason}
          maxLength={TRADE_REJECT_REASON_MAX}
          placeholder="მიზეზი (არასავალდებულო)"
          placeholderTextColor={theme.textMuted}
          className="rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
        />
        <View className="flex-row justify-end gap-2">
          <Pressable onPress={() => setRejecting(false)} disabled={busy} className="rounded-md px-3 py-2">
            <Text className="text-sm text-zinc-600 dark:text-zinc-300">უკან</Text>
          </Pressable>
          <Pressable onPress={() => onReview('reject', reason)} disabled={busy} className="rounded-md bg-red-600 px-3 py-2">
            <Text className="text-sm font-semibold text-white">უარვყოფ</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-row justify-end gap-2" style={{ opacity: busy ? 0.5 : 1 }}>
      <Pressable onPress={() => setRejecting(true)} disabled={busy} className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-3 py-2">
        <Text className="text-sm text-zinc-700 dark:text-zinc-200">უარყოფა</Text>
      </Pressable>
      <Pressable onPress={approve} disabled={busy} className="rounded-md bg-teal-600 px-3 py-2">
        <Text className="text-sm font-semibold text-white">დადასტურება</Text>
      </Pressable>
    </View>
  );
}

/** გაცვლები — my trades and requests, and for approvers the requests waiting for them. */
export default function TradesScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { gutter } = useLayout();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>(params.tab === 'approvals' ? 'approvals' : 'mine');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // A notification tapped while the screen is already open carries a new tab. Adjusted
  // during render, so the old tab is never drawn first.
  const [asked, setAsked] = useState(params.tab);
  if (params.tab !== asked) {
    setAsked(params.tab);
    if (params.tab === 'approvals' || params.tab === 'mine') setTab(params.tab);
  }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['trade-lists'],
    queryFn: () => tradesApi.getLists(),
    refetchInterval: REFRESH_MS,
    refetchOnMount: 'always',
  });

  const act = async (work: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setError(await work());
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      await refetch();
    } catch {
      setError(REVIEW_REFUSAL_LABELS.error);
    } finally {
      setBusy(false);
    }
  };

  const cancel = (tradeId: number) =>
    Alert.alert('გავაუქმო მოთხოვნა?', undefined, [
      { text: 'არა', style: 'cancel' },
      {
        text: 'გაუქმება',
        style: 'destructive',
        onPress: () =>
          void act(async () => ((await tradesApi.cancel(tradeId)) ? null : 'მოთხოვნა უკვე აღარ ელოდება')),
      },
    ]);

  const review = (tradeId: number, decision: ReviewDecision, reason?: string) =>
    void act(async () => {
      const result = await tradesApi.review(tradeId, decision, reason?.trim() || undefined);
      return result.success ? null : REVIEW_REFUSAL_LABELS[result.reason];
    });

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const shown: Tab = data?.canApprove ? tab : 'mine';
  const wanted = code.trim();
  const approvals = (data?.approvals ?? []).filter((r) => !wanted || r.code?.startsWith(wanted));

  const chip = (id: Tab, label: string) => (
    <Pressable
      onPress={() => {
        setTab(id);
        setError(null);
      }}
      className={`px-4 py-1.5 rounded-full border ${
        shown === id ? 'bg-teal-600 border-teal-600' : 'bg-white dark:bg-zinc-900 border-zinc-300 dark:border-zinc-700'
      }`}
    >
      <Text className={`text-sm font-medium ${shown === id ? 'text-white' : 'text-zinc-700 dark:text-zinc-300'}`}>{label}</Text>
    </Pressable>
  );

  return (
    <KeyboardScrollView
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={{ flexGrow: 1, padding: 16, paddingHorizontal: 16 + gutter, paddingBottom: 16 + insets.bottom, gap: 8 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[Colors.brand]} tintColor={Colors.brand} />
      }
    >
      {data?.canApprove && (
        <View className="flex-row flex-wrap gap-2">
          {chip('mine', 'ჩემი გაცვლები')}
          {chip('approvals', `დასადასტურებელი (${data.approvals.length})`)}
        </View>
      )}

      {!!error && <Text className="text-sm text-red-600 dark:text-red-400">{error}</Text>}

      {isLoading && (
        <View className="py-6 items-center">
          <ActivityIndicator color={Colors.brand} />
        </View>
      )}
      {isError && !data && (
        <Pressable onPress={() => refetch()} className="py-6 items-center">
          <Text className="text-sm text-zinc-500 dark:text-zinc-400">ჩატვირთვა ვერ მოხერხდა</Text>
          <Text className="text-brand text-sm font-semibold mt-2">ხელახლა ცდა</Text>
        </Pressable>
      )}

      {data && shown === 'mine' && (
        <>
          {data.mine.length === 0 && (
            <Text className="py-6 text-center text-sm text-zinc-500">ჯერ არცერთი გაცვლა არ გაქვს</Text>
          )}
          {data.mine.map((record) => (
            <TradeRecord key={record.id} record={record} view="mine">
              {record.status === 'pending' ? (
                <Pressable onPress={() => cancel(record.id)} disabled={busy} hitSlop={6} className="self-start">
                  <Text className="text-sm text-red-600 dark:text-red-400">მოთხოვნის გაუქმება</Text>
                </Pressable>
              ) : null}
            </TradeRecord>
          ))}
        </>
      )}

      {data && shown === 'approvals' && (
        <>
          <TextInput
            disableFullscreenUI
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            placeholder="კოდით ძებნა"
            placeholderTextColor={theme.textMuted}
            className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-3 py-2.5 text-sm text-zinc-900 dark:text-zinc-100"
          />
          {approvals.length === 0 && (
            <Text className="py-6 text-center text-sm text-zinc-500">
              {wanted ? 'ასეთი კოდით მოთხოვნა არ არის' : 'დასადასტურებელი არაფერია'}
            </Text>
          )}
          {approvals.map((record) => (
            <TradeRecord key={record.id} record={record} view="approval">
              <ReviewButtons record={record} busy={busy} onReview={(decision, reason) => review(record.id, decision, reason)} />
            </TradeRecord>
          ))}
        </>
      )}
    </KeyboardScrollView>
  );
}
