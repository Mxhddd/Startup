// Families (v8): requests first (the thing to act on), each with the stop to pick and approve or
// decline; then the van's invite link; then the children riding, in stop order, in one quiet list.
// Removing a child from the van opens a sheet with a hold, so it never happens by accident.
// Data: memberships via the "app" Edge Function (membership.decide, rider.remove); the invite link
// goes straight to the share sheet and is never shown or logged.
import { driver, plans, type BonusMonth } from '@pohnch/client';
import { colors, elevation, space, useLang } from '@pohnch/ui';
import { AppText, ApprovalCard, ChoiceChip, EditSheet, InviteCard, PressableScale, TapButton, TextField } from '@pohnch/ui/native';
import { ApiError, normaliseInviteCode } from '@pohnch/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { Screen } from '../components/Screen';
import { useDriver } from '../state/DriverStore';

const layout = LinearTransition.springify().damping(24).stiffness(200);

export default function Families() {
  const { t, dir } = useLang();
  const d = useDriver();
  const [stopFor, setStopFor] = useState<Record<string, string>>({});
  const [error, setError] = useState(false);
  const [removing, setRemoving] = useState<{ membershipId: string; name: string } | null>(null);
  const [decided, setDecided] = useState<string[]>([]);
  const [link, setLink] = useState<{ url: string; code: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState<string | null>(null);
  // Pricing v2: with billing on for the van, which riders' families are on Pohnch Plus, and the bonus.
  const [paid, setPaid] = useState<Record<string, boolean>>({});
  const [bonus, setBonus] = useState<BonusMonth | null>(null);
  const vanId = d.van?.id;
  useEffect(() => {
    if (!vanId) return;
    plans.billingOn().then((on) => {
      if (!on) return;
      plans.vanPaidChildren(vanId).then(setPaid).catch(() => {});
      plans.myBonus().then((b) => setBonus(b.find((x) => x.open) ?? null)).catch(() => {});
    });
  }, [vanId]);
  const decidedRef = decided;
  const requests = d.requests.filter((r) => !decided.includes(r.membershipId));
  if (!d.van) return null;
  const van = d.van;
  const row = dir === 'rtl' ? 'row-reverse' : 'row';
  const position = (stopId: string | null) => d.stops.find((s) => s.id === stopId)?.position ?? 999;
  const riders = [...d.riders].filter((r) => !r.membershipId || !decidedRef.includes(r.membershipId)).sort((a, b) => position(a.stopId) - position(b.stopId) || a.firstName.localeCompare(b.firstName));

  const share = async () => {
    setError(false);
    try {
      setLink(await driver.driverApi.inviteLink(van.id));
    } catch {
      setError(true);
    }
  };
  // v24: a parent's "invite my driver" code, typed here (the link may not reach the app after installing).
  const addByCode = async () => {
    const c = normaliseInviteCode(code);
    if (!c) return setCodeMsg(t('parent.join.codeBad'));
    setCodeMsg(null);
    try {
      await driver.driverApi.acceptFamilyInvite({ code: c }, van.id);
      setCode('');
      setCodeMsg(t('driver.invite.done'));
      void d.actions.refresh();
    } catch (e) {
      setCodeMsg(e instanceof ApiError && e.code === 'invite_invalid' ? t('driver.invite.bad') : t('error.generic'));
    }
  };
  // v21: the card leaves the list on the tap; the reload follows. If the server says no, it comes back.
  const decide = async (membershipId: string, approve: boolean) => {
    setError(false);
    setDecided((x) => [...x, membershipId]);
    try {
      await driver.driverApi.decide(membershipId, approve, approve ? stopFor[membershipId] ?? null : null);
    } catch {
      setError(true);
      setDecided((x) => x.filter((y) => y !== membershipId));
    }
    void d.actions.refresh();
  };
  const remove = async () => {
    if (!removing) return;
    const { membershipId } = removing;
    setRemoving(null);
    setDecided((x) => [...x, membershipId]);
    try {
      await driver.driverApi.removeRider(membershipId);
    } catch {
      setError(true);
      setDecided((x) => x.filter((y) => y !== membershipId));
    }
    void d.actions.refresh();
  };

  return (
    <Screen title={t('driver.families.title')}>
      {error ? <AppText bold color={colors.dangerText}>{t('error.generic')}</AppText> : null}

      {requests.length > 0 ? (
        <Animated.View layout={layout} style={{ gap: space.md }}>
          <AppText variant="headline">{t('driver.families.requests')} · {String(requests.length)}</AppText>
          {requests.map((r) => (
            <Animated.View key={r.membershipId} entering={FadeInDown.springify().damping(22).stiffness(300)} layout={layout} style={{ gap: space.sm }}>
              <AppText variant="small" bold color={colors.ink2}>{t('driver.families.pickStop')}</AppText>
              <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 8 }}>
                {d.stops.map((s) => (
                  <ChoiceChip key={s.id} label={`${s.position}. ${s.label}`} on={stopFor[r.membershipId] === s.id} onPress={() => setStopFor((m) => ({ ...m, [r.membershipId]: s.id }))} />
                ))}
              </View>
              <ApprovalCard child={r.firstName} stop={d.stops.find((s) => s.id === stopFor[r.membershipId])?.label ?? '—'}
                onApprove={() => decide(r.membershipId, true)} onDecline={() => decide(r.membershipId, false)} />
            </Animated.View>
          ))}
        </Animated.View>
      ) : null}

      {/* v24: families can ask to join before the papers are checked; approving waits for the check. */}
      {/* Bug fix (2 Dec): a switched-off van can't make invite links; say why instead of "something went wrong". */}
      {van.switched_off_at ? (
        <AppText bold color={colors.dangerText} testID="van-off-note">{t('driver.van.offNote')}</AppText>
      ) : (
        <InviteCard onShare={share} link={link} message={`${van.name} · ${t('app.parent.name')}`} note={van.verified_at ? null : t('driver.invite.beforeCheck')} />
      )}
      <View style={{ gap: space.sm }}>
        <AppText variant="headline">{t('driver.code.title')}</AppText>
        <TextField label={t('parent.join.codeLabel')} value={code} onChange={setCode} ltr maxLength={12} testID="driver-code" />
        {codeMsg ? <AppText bold color={codeMsg === t('driver.invite.done') ? colors.zamurradOnTint : colors.dangerText}>{codeMsg}</AppText> : null}
        <TapButton icon="plus" label={t('driver.code.go')} disabled={!code.trim()} onConfirm={addByCode} testID="driver-code-go" />
      </View>
      {requests.length === 0 ? <AppText variant="secondary">{t('driver.families.none')}</AppText> : null}

      {bonus ? (
        <View testID="bonus-card" style={{ backgroundColor: colors.white, borderRadius: 24, borderCurve: 'continuous', boxShadow: elevation.e1, padding: space.lg, gap: 4 }}>
          <AppText variant="headline">{t('plus.drv.title')}</AppText>
          <AppText bold style={{ fontSize: 18 }}>{t('plus.drv.amount', { amount: bonus.amount })}</AppText>
          <AppText color={colors.ink2}>{bonus.trackedPct === null ? t('plus.drv.noPct') : t('plus.drv.line', { n: bonus.payingChildren, pct: bonus.trackedPct })}</AppText>
          <AppText variant="small" color={colors.ink2}>{t('plus.drv.rule')}</AppText>
        </View>
      ) : null}

      <Animated.View layout={layout} style={{ gap: space.sm }}>
        <AppText variant="headline">{t('driver.families.riders', { n: riders.length })}</AppText>
        {riders.length > 0 ? (
          <View style={{ backgroundColor: colors.white, borderRadius: 24, borderCurve: 'continuous', boxShadow: elevation.e1, paddingHorizontal: space.lg }}>
            {riders.map((r, i) => {
              const stop = d.stops.find((s) => s.id === r.stopId);
              return (
                <Animated.View key={r.childId} entering={FadeInDown.delay(i * 30).springify().damping(22).stiffness(300)} layout={layout}
                  style={{ flexDirection: row, alignItems: 'center', gap: space.md, minHeight: 72 }}>
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.neel, alignItems: 'center', justifyContent: 'center' }}>
                    <AppText variant="number" color={colors.white} style={{ fontSize: 15, lineHeight: 20 }}>{stop ? String(stop.position) : '—'}</AppText>
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText bold style={{ fontSize: 18 }}>{r.firstName}</AppText>
                    <AppText variant="small" color={colors.ink2}>{stop?.label ?? '—'}</AppText>
                    {paid[r.childId] === false ? <AppText variant="small" bold color={colors.kesarText} testID={`rider-unpaid-${i}`}>{t('plus.drv.not')}</AppText> : null}
                  </View>
                  <PressableScale accessibilityRole="button" accessibilityLabel={`${t('driver.families.remove')} ${r.firstName}`} scaleTo="chip"
                    onPress={() => r.membershipId && setRemoving({ membershipId: r.membershipId, name: r.firstName })} testID={`rider-remove-${i}`}
                    faceStyle={{ minHeight: 64, paddingHorizontal: 14, justifyContent: 'center' }}>
                    <AppText bold color={colors.ink2} style={{ fontSize: 15 }}>{t('parent.menu.remove')}</AppText>
                  </PressableScale>
                </Animated.View>
              );
            })}
          </View>
        ) : null}
      </Animated.View>

      <EditSheet visible={removing !== null} title={removing ? t('driver.families.removeTitle', { name: removing.name }) : ''} onClose={() => setRemoving(null)} testID="rider-remove-sheet">
        <AppText variant="secondary">{t('driver.families.removeBody')}</AppText>
        <TapButton hold tone="quiet" label={t('driver.families.remove')} onConfirm={remove} testID="rider-remove-confirm" />
      </EditSheet>
    </Screen>
  );
}
