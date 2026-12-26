import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { expo } from '../app.json';
import { readTimes } from './timing';
import { Button, Copy, Title, ink, muted, panel } from './ui';

const endDate = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

function Line({label, value}) {
  return <View style={styles.line}>
    <Text style={styles.label}>{label}</Text>
    <Text style={styles.value}>{value}</Text>
  </View>;
}

export default function Account({load, logout, close, profile, onSelectProfile}) {
  const [state, setState] = useState({loading: true});
  const [revision, refresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({loading: true});
    load(controller.signal).then(user => {
      if (!controller.signal.aborted) setState({user});
    }, error => {
      if (!controller.signal.aborted) setState({error: error.message});
    });
    return () => controller.abort();
  }, [load, revision]);

  useEffect(() => {
    if (!close) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close]);

  const user = state.user;
  const endsAt = Date.parse(user?.activePackage?.endsAt);
  const active = Boolean(user?.status !== 'blocked' && user?.hasActiveSubscription && endsAt > Date.now());
  const remainingDays = Math.ceil((endsAt - Date.now()) / 86_400_000);
  const model = [Platform.constants.Manufacturer, Platform.constants.Model].filter(Boolean).join(' ');

  async function showTestDetails() {
    Alert.alert('Bu cihazdaki süreler', await readTimes());
  }

  function confirmLogout() {
    Alert.alert('Oturumu kapat', 'Flixify bu TV’deki oturumu kapatacak.', [
      {text: 'Vazgeç', style: 'cancel'},
      {text: 'Çıkış yap', onPress: logout},
    ]);
  }

  return <ScrollView scrollAnimationEnabled={false} style={styles.scroll} contentContainerStyle={styles.content}>
    {close && <Title>Hesabım</Title>}
    <View style={styles.card}>
      <Copy>İzleme paketi</Copy>
      {user ? <>
        <Title size={25}>{user.activePackage?.title || 'İzleme erişimi'}</Title>
        {!!user.email && <Line label="E-posta" value={user.email}/>}
        <Line label="Üyelik" value={active ? 'Aktif' : 'Aktif paket yok'}/>
        {Number.isFinite(endsAt) && <Line label="Bitiş" value={endDate.format(endsAt)}/>}
        {active && <Line label="Kalan süre" value={`${remainingDays} gün`}/>}
        {profile && <Line label="İzleme profili" value={profile.name}/>}
      </> : <Copy>{state.loading ? 'Üyelik bilgisi alınıyor…' : state.error}</Copy>}
      <Button disabled={state.loading} onPress={()=>refresh(value=>value+1)}>Paket bilgisini yenile</Button>
    </View>
    <View style={styles.card}>
      <Title size={22}>Bu televizyon</Title>
      {!!model && <Line label="Cihaz" value={model}/>}
      <Line label="Flixify sürümü" value={`${expo.version} (${expo.android.versionCode})`}/>
      <View style={styles.actions}>
        {onSelectProfile && <Button onPress={onSelectProfile}>Profil değiştir</Button>}
        <Button onPress={showTestDetails}>Test bilgisi</Button>
        <Button onPress={confirmLogout}>Çıkış yap</Button>
        {close && <Button onPress={close}>Geri</Button>}
      </View>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroll: {flex: 1},
  content: {gap: 14, paddingBottom: 16},
  card: {backgroundColor: panel, borderRadius: 15, borderWidth: 1, borderColor: '#292b35', padding: 17, gap: 9},
  line: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12},
  label: {color: muted, fontSize: 15, flexShrink: 0},
  value: {color: ink, fontSize: 16, fontWeight: '600', textAlign: 'right', flexShrink: 1},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4},
});
