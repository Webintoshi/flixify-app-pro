import React, {useEffect, useRef, useState} from 'react';
import {BackHandler, ScrollView, TextInput, View} from 'react-native';
import {Button, Copy, Logo, Title, field} from './ui';

export default function ProfilePicker({viewer, choices, onSelected, onCancel, logout, signal}) {
  const [target, choose] = useState(null);
  const [pin, setPin] = useState('');
  const [waiting, wait] = useState(false);
  const [error, report] = useState('');
  const selecting = useRef(false);
  function back() {
    if (selecting.current) return true;
    if (target) {
      choose(null);
      setPin('');
      report('');
      return true;
    }
    if (!choices.activeId) return false;
    onCancel();
    return true;
  }
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', back);
    return () => subscription.remove();
  });
  async function pick(profile) {
    if (selecting.current || signal.aborted) return;
    if (profile.id === choices.activeId) return onCancel();
    report('');
    if (profile.locked && !target) {
      choose(profile);
      return;
    }
    if (profile.locked && pin.length !== 4) return;
    selecting.current = true;
    wait(true);
    try {
      const context = await viewer.select(profile, pin);
      if (!signal.aborted) onSelected(context);
    } catch (e) {
      if (signal.aborted) return;
      setPin('');
      report(e.status === 429 ? 'Çok fazla deneme yapıldı. Bir süre sonra tekrar dene.'
        : e.code === 'wrong_pin' ? 'Profil PIN kodu yanlış.'
        : e.code === 'stale' ? 'Profil değişti. Profilleri yeniden yükle.'
        : e.message);
    } finally {
      selecting.current = false;
      if (!signal.aborted) wait(false);
    }
  }

  return <ScrollView scrollAnimationEnabled={false} contentContainerStyle={{
    flexGrow:1, padding:36, justifyContent:'center', gap:14,
  }}>
    <Logo/>
    <Title>{target ? target.name : 'Kim izliyor?'}</Title>
    {target ? <>
      <Copy>Dört haneli profil PIN kodunu gir.</Copy>
      <TextInput accessibilityLabel="Profil PIN kodu" autoFocus secureTextEntry keyboardType="number-pad"
        maxLength={4} autoCorrect={false} editable={!waiting} value={pin} style={[field, {alignSelf:'flex-start'}]}
        onChangeText={value => setPin(value.replace(/\D/g, ''))} onSubmitEditing={() => pick(target)}/>
      <Button disabled={waiting || pin.length !== 4} onPress={() => pick(target)}>Profile geç</Button>
    </> : <View style={{flexDirection:'row', flexWrap:'wrap', gap:10}}>
      {choices.profiles.map((profile, index) =>
        <Button key={profile.id} preferred={index === 0} selected={profile.id === choices.activeId}
          disabled={waiting} onPress={() => pick(profile)}>
          {profile.name + (profile.isChild ? ' · Çocuk' : '') + (profile.locked ? ' · PIN' : '')}
        </Button>)}
    </View>}
    {!!error && <Copy>{error}</Copy>}
    {waiting && <Copy>Profil doğrulanıyor…</Copy>}
    {(target || choices.activeId) && <Button onPress={back} disabled={waiting}>Geri</Button>}
    <Button onPress={logout}>Oturumu kapat</Button>
  </ScrollView>;
}
