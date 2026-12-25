import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { api, installation, saveSession } from './network';
import { pairingChallenge, pairingPollInterval, pairingProof } from './devicePairing.mjs';
import { Action, TvControl } from './browseControls';
import { Button, Copy, Logo, Title, field } from './ui';

const pendingStatuses = new Set(['pending', 'slow_down']);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const codePattern = /^\d{6}$/;
const preparingCode = 'QR kodu hazırlanıyor…';
const remoteLoginLabel = 'Kumandayla giriş yap';
const posterWall = require('../assets/login/poster-wall.jpg');

function PairingScreen({ qr, message, renew, useRemote }) {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 960, height / 540);
  const size = units => Math.round(units * scale);
  const preparing = !qr && (!message || message === preparingCode);
  const qrSize = size(112);

  return (
    <View style={styles.pairingScreen}>
      <Image accessible={false} importantForAccessibility="no" pointerEvents="none"
        fadeDuration={0} source={posterWall} resizeMode="cover" style={styles.posterWall} />
      <View style={styles.pairingContent}>
        <Text style={[styles.wordmark, {fontSize: size(32), lineHeight: size(37)}]}>Flixify</Text>
        <Text accessibilityRole="header"
          style={[styles.pairingTitle, {fontSize: size(38), lineHeight: size(42), marginTop: size(17)}]}>
          {'Giriş yap\nveya kaydol'}
        </Text>
        <View style={[styles.pairing, {marginTop: size(44), gap: size(18)}]}>
          <View style={{width: qrSize}}>
            <View style={[styles.qrCard, !qr && styles.pendingCard, {width: qrSize, height: qrSize}]}>
              {qr ? <Image accessible accessibilityRole="image" accessibilityLabel="TV’ye giriş için QR kodu"
                fadeDuration={0} resizeMode="contain" source={{uri: qr.qr}} style={styles.qrImage} />
                : preparing && <ActivityIndicator size="small" color="#f2f1ef" />}
            </View>
            {!!qr && <Text accessibilityLabel={'Eşleştirme kodu ' + qr.userCode}
              style={[styles.shortCode, {top: qrSize + size(6), fontSize: size(11)}]}>{qr.userCode}</Text>}
          </View>
          <View style={[styles.instructions, {width: size(222), minHeight: qrSize, gap: size(4)}]}>
            <Text accessibilityLiveRegion="polite"
              style={[styles.scanPrompt, {fontSize: size(message ? 15 : 17), lineHeight: size(message ? 19 : 21)}]}>
              {message || (qr ? 'Telefonunla\nQR kodu tara' : preparingCode)}
            </Text>
            {!qr && !preparing && <Action title="Kodu yenile" icon="refresh" variant="quiet"
              style={styles.renew} onPress={renew} />}
            <TvControl label={remoteLoginLabel} preferred onPress={useRemote} focusStyle={styles.remoteFocused}
              style={[styles.remoteButton, {height: size(46)}]}>
              <View style={styles.remoteButtonFace}>
                <Text numberOfLines={1} style={[styles.remoteButtonLabel, {fontSize: size(16)}]}>{remoteLoginLabel}</Text>
              </View>
            </TvControl>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function Login({ enter }) {
  const [mode, setMode] = useState('qr');
  const [attempt, retry] = useState(0);
  const [qr, setQr] = useState(null);
  const [message, note] = useState('');
  const [value, type] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [busy, wait] = useState(false);
  const manual = useRef(null);

  function changeMode(nextMode) {
    manual.current?.abort();
    manual.current = null;
    wait(false);
    setChallenge(null);
    setQr(null);
    type('');
    note('');
    setMode(nextMode);
  }

  useEffect(() => () => manual.current?.abort(), []);
  useEffect(() => {
    if (mode === 'qr') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      changeMode('qr');
      return true;
    });
    return () => back.remove();
  }, [mode]);

  useEffect(() => {
    if (mode !== 'qr') return;
    const controller = new AbortController();
    const { signal } = controller;
    let proof;
    let polling;
    let expiration;
    let saving = false;
    let adopted = false;

    function cancel() {
      if (!proof || adopted) return;
      const target = proof;
      proof = null;
      void api('/auth/device/cancel', target).catch(() => {});
    }
    function finish(text) {
      clearTimeout(polling);
      clearTimeout(expiration);
      setQr(null);
      note(text);
      controller.abort();
      cancel();
    }

    async function start() {
      setQr(null);
      note(preparingCode);
      try {
        const installationId = await installation();
        if (signal.aborted) return;
        const reply = await api('/auth/device/start', {
          platform: 'android_tv',
          deviceName: 'Flixify Android TV',
          installationId,
        }, null, signal);
        proof = pairingProof(reply);
        if (signal.aborted) { cancel(); return; }
        const display = pairingChallenge(reply);
        let interval = display.interval;
        setQr(display);
        note('');

        async function poll() {
          if (signal.aborted || saving) return;
          if (Date.now() >= display.expiresAt) {
            finish('Kodun süresi doldu. Yeni kod alabilirsin.');
            return;
          }
          try {
            const result = await api('/auth/device/token', proof, null, signal);
            if (signal.aborted) return;
            if (result.status === 'authorized') {
              saving = true;
              note('Giriş tamamlanıyor…');
              const session = await saveSession(result.session, signal);
              if (signal.aborted) return;
              adopted = true;
              clearTimeout(expiration);
              void api('/auth/device/ack', proof).catch(() => {});
              enter(session);
              return;
            }
            if (!pendingStatuses.has(result.status)) {
              finish(result.status === 'denied' ? 'Giriş isteği telefondan reddedildi.' : 'Eşleştirme sona erdi. Yeni kod alabilirsin.');
              return;
            }
            interval = pairingPollInterval(interval, result);
            note('');
          } catch {
            if (signal.aborted) return;
            saving = false;
            interval = Math.min(60, interval + 3);
            note('Bağlantı yeniden deneniyor…');
          }
          polling = setTimeout(poll, interval * 1000);
        }

        expiration = setTimeout(() => finish('Kodun süresi doldu. Yeni kod alabilirsin.'), display.expiresAt - Date.now());
        polling = setTimeout(poll, interval * 1000);
      } catch (error) {
        if (!signal.aborted) finish(error.message);
      }
    }

    void start();
    return () => {
      clearTimeout(polling);
      clearTimeout(expiration);
      controller.abort();
      cancel();
    };
  }, [mode, attempt, enter]);

  const input = value.trim();
  const validInput = (challenge ? codePattern : emailPattern).test(input);

  async function submit() {
    if (manual.current || !validInput) return;
    const controller = new AbortController();
    const { signal } = controller;
    manual.current = controller;
    wait(true);
    note('');
    try {
      const installationId = await installation();
      if (signal.aborted) return;
      if (challenge) {
        const reply = await api('/auth/email/verify', {
          installationId, challengeId: challenge.challengeId, challengeSecret: challenge.challengeSecret, code: input,
        }, null, signal);
        if (signal.aborted) return;
        const session = await saveSession(reply.session ?? reply, signal);
        if (!signal.aborted) enter(session);
      } else {
        const reply = await api('/auth/email/request', {
          installationId, email: input, intent: 'login', platform: 'android_tv', deviceName: 'Flixify Android TV',
        }, null, signal);
        if (signal.aborted) return;
        setChallenge(reply);
        type('');
        note('E-postana gelen altı haneli kodu gir.');
      }
    } catch (error) {
      if (!signal.aborted) note(error.message);
    } finally {
      if (manual.current === controller) {
        manual.current = null;
        wait(false);
      }
    }
  }

  if (mode === 'qr') return <PairingScreen qr={qr} message={message}
    renew={() => retry(number => number + 1)} useRemote={() => changeMode('email')} />;

  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <Logo />
        <Title size={34}>{remoteLoginLabel}</Title>
        <TextInput
          accessibilityLabel={challenge ? '6 haneli kod' : 'E-posta adresi'}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
          keyboardType={challenge ? 'number-pad' : 'email-address'}
          maxLength={challenge ? 6 : 254}
          placeholder={challenge ? '6 haneli kod' : 'E-posta adresi'}
          placeholderTextColor="#a7a8af"
          style={field}
          value={value}
          onChangeText={type}
          onSubmitEditing={submit}
        />
        {!!message && <Copy>{message}</Copy>}
        <Button onPress={submit} disabled={busy || !validInput}>{challenge ? 'Giriş yap' : 'Kod gönder'}</Button>
        <Button onPress={() => changeMode('qr')}>QR ile giriş yap</Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pairingScreen: {flex: 1, backgroundColor: '#09090b'},
  posterWall: {...StyleSheet.absoluteFillObject, width: '100%', height: '100%'},
  pairingContent: {position: 'absolute', left: '6.67%', bottom: '14.4%', alignItems: 'flex-start'},
  wordmark: {color: '#ec2943', fontWeight: '800', includeFontPadding: false},
  pairingTitle: {color: '#f4f3f2', fontWeight: '800', includeFontPadding: false},
  pairing: {flexDirection: 'row'},
  qrCard: {backgroundColor: '#fff', borderRadius: 8, overflow: 'hidden', justifyContent: 'center', alignItems: 'center'},
  pendingCard: {backgroundColor: '#171719'},
  qrImage: {width: '100%', height: '100%'},
  shortCode: {position: 'absolute', left: 0, right: 0, textAlign: 'center', color: '#b9b8bf', fontWeight: '600', letterSpacing: 0.6},
  instructions: {justifyContent: 'space-between', paddingTop: 4},
  scanPrompt: {color: '#dedde0', includeFontPadding: false},
  renew: {alignSelf: 'flex-start', minHeight: 32},
  remoteButton: {padding: 1, borderRadius: 11},
  remoteFocused: {borderColor: '#ff334e'},
  remoteButtonFace: {flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f4f3f2', borderRadius: 8},
  remoteButtonLabel: {color: '#131316', fontWeight: '800', includeFontPadding: false},
  screen: {flex: 1, justifyContent: 'center', paddingHorizontal: '8%', backgroundColor: '#101018'},
  card: {alignSelf: 'flex-start', maxWidth: '100%', padding: 28, gap: 14, borderRadius: 16,
    backgroundColor: '#1b1826', borderWidth: 1, borderColor: '#383146', alignItems: 'flex-start'},
});
