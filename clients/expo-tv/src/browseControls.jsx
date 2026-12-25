import React, {useEffect, useRef, useState} from 'react';
import {FlatList, Image, Modal, Pressable, StyleSheet, Text, TextInput, TVFocusGuideView, View} from 'react-native';
import {fold} from './catalog.mjs';
import {formatCount} from './browseCatalog.mjs';

export const colors = {
  background: '#111012',
  rail: '#171518',
  panel: '#201e21',
  selected: '#2b262c',
  border: '#38343a',
  text: '#faf7f8',
  muted: '#b9b1b9',
  accent: '#ff4e65',
  primary: '#b92340',
  focus: '#fff5f7',
};

const icons = {
  home: require('../assets/browse/home.png'),
  live: require('../assets/browse/live.png'),
  movie: require('../assets/browse/movie.png'),
  series: require('../assets/browse/series.png'),
  heart: require('../assets/browse/heart.png'),
  heartFill: require('../assets/browse/heart-fill.png'),
  search: require('../assets/browse/search.png'),
  account: require('../assets/browse/account.png'),
  categories: require('../assets/browse/filter.png'),
  globe: require('../assets/browse/globe.png'),
  down: require('../assets/browse/down.png'),
  check: require('../assets/browse/check.png'),
  close: require('../assets/browse/close.png'),
  more: require('../assets/browse/more.png'),
  play: require('../assets/player/play.png'),
  next: require('../assets/player/next.png'),
  previous: require('../assets/player/previous.png'),
  refresh: require('../assets/player/retry.png'),
};

export function Icon({name, size = 18, color = colors.text}) {
  return <Image accessible={false} importantForAccessibility="no" source={icons[name]} resizeMode="contain"
    style={{width: size, height: size, tintColor: color}}/>;
}

export function TvControl({label, selected, disabled, preferred, style, focusStyle = styles.focused, children, onFocus, ...handlers}) {
  const target = useRef(null);
  useEffect(() => {
    if (!preferred || disabled) return;
    const frame = requestAnimationFrame(() => target.current?.requestTVFocus?.());
    return () => cancelAnimationFrame(frame);
  }, [preferred, disabled]);

  return <Pressable ref={target} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{selected: !!selected, disabled: !!disabled}}
    disabled={disabled} hasTVPreferredFocus={!!preferred && !disabled} onFocus={onFocus}
    style={({focused}) => [styles.focusRing, typeof style === 'function' ? style(focused) : style,
      focused && focusStyle, disabled && styles.disabled]} {...handlers}>
    {typeof children === 'function' ? ({focused}) => children(focused) : children}
  </Pressable>;
}

export function Action({
  title, label, icon, endIcon, subtitle, count, selected, preferred, disabled,
  variant = 'panel', style, accent, onFocus, onPress,
}) {
  const rail = variant === 'rail';
  const outline = variant === 'field';
  const tonal = accent || (rail && selected);
  const textColor = accent ? colors.accent : rail && !selected ? colors.muted : colors.text;

  return <TvControl label={label || title} selected={selected} preferred={preferred} disabled={disabled}
    onPress={onPress} onFocus={onFocus}
    style={focused => [styles.action, styles[variant],
      selected && rail && {backgroundColor: colors.selected},
      selected && variant === 'pill' && {backgroundColor: colors.primary},
      outline && {borderColor: colors.border}, focused && variant !== 'primary' && {backgroundColor: colors.selected},
      style]}>
    {rail && selected && <View style={styles.activeMark}/>}
    {!!icon && <Icon name={icon} size={rail ? 21 : 18} color={tonal ? colors.accent : textColor}/>}
    {!!title && <View style={styles.actionCopy}>
      <Text numberOfLines={1} style={[styles.label, rail && styles.railLabel, {color: textColor}]}>{title}</Text>
      {!!subtitle && <Text numberOfLines={1} style={styles.subtitle}>{subtitle}</Text>}
    </View>}
    {count != null && <Text style={styles.count}>{formatCount(count)}</Text>}
    {!!endIcon && <Icon name={endIcon} size={16} color={textColor}/>}
  </TvControl>;
}

function Dialog({children, onClose, onShow, dropdown, width}) {
  return <Modal transparent animationType="none" statusBarTranslucent navigationBarTranslucent
    onShow={onShow} onRequestClose={onClose}>
    <View style={[styles.scrim, dropdown && styles.dropdownScrim]}>
      <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight
        style={[styles.dialog, dropdown ? styles.dropdown : {width}]}>
        {children}
      </TVFocusGuideView>
    </View>
  </Modal>;
}

function DialogHeader({title, close, onFocus}) {
  return <View style={styles.dialogHeader}>
    <Text accessibilityRole="header" style={styles.dialogTitle}>{title}</Text>
    <Action label="Kapat" icon="close" variant="quiet" onFocus={onFocus} onPress={close}/>
  </View>;
}

function Entry({value, change, prompt, onSubmit, inputRef, keyboardType, autoFocus, onFocus}) {
  const [focused, setFocused] = useState(false);
  return <View style={[styles.entry, focused && styles.entryFocused]}>
    {keyboardType !== 'number-pad' && <Icon name="search" color={colors.muted}/>}
    <TextInput ref={inputRef} autoFocus={autoFocus} onFocus={() => {setFocused(true); onFocus?.();}}
      onBlur={() => setFocused(false)} accessibilityLabel={prompt} placeholder={prompt}
      placeholderTextColor={colors.muted} value={value} onChangeText={change}
      onSubmitEditing={onSubmit} submitBehavior="blurAndSubmit" returnKeyType={onSubmit ? 'search' : 'done'}
      selectionColor={colors.accent} autoCapitalize="none" autoCorrect={false}
      maxLength={keyboardType === 'number-pad' ? 5 : 100} keyboardType={keyboardType} style={styles.input}/>
  </View>;
}

export function EntryDialog({title, prompt, initial, action, close, submit, max, focus}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const input = useRef(null);
  function confirm() {
    if (max && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max)) {
      setError('1 ile ' + formatCount(max) + ' arasında bir sayfa gir.');
      return;
    }
    submit(max ? Number(value) : value.trim());
  }
  return <Dialog onClose={close} onShow={() => input.current?.focus()} width={410}>
    <DialogHeader title={title} close={close} onFocus={() => focus('entry-close')}/>
    <Entry inputRef={input} prompt={prompt} value={value} keyboardType={max ? 'number-pad' : 'default'}
      onFocus={() => focus('entry-input')} change={text => {setValue(text); setError('');}} onSubmit={confirm}/>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.status}>{error}</Text>}
    <View style={styles.dialogActions}>
      {!!initial && !max && <Action title="Temizle" variant="quiet" onFocus={() => focus('entry-clear')} onPress={() => submit('')}/>}
      <Action title={action} variant="primary" onFocus={() => focus('entry-submit')} onPress={confirm}/>
    </View>
  </Dialog>;
}

const choiceHeight = 42;

export function ChoiceDialog({title, entries, selected, close, choose, focus, dropdown = false, status}) {
  const [query, search] = useState('');
  const [visible, setVisible] = useState(false);
  const needle = fold(query.trim());
  const seen = entries.filter(entry => fold(entry.title).includes(needle));
  const selectedRow = seen.findIndex(entry => entry.id === selected);
  return <Dialog onClose={close} onShow={() => setVisible(true)} dropdown={dropdown} width={474}>
    {dropdown ? <Text accessibilityRole="header" style={styles.dropdownTitle}>{title}</Text>
      : <DialogHeader title={title} close={close} onFocus={() => focus('category-close')}/>}
    {!dropdown && <Entry prompt="Kategori ara" value={query} change={search} onFocus={() => focus('category-search')}/>}
    {!!status && <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>}
    <FlatList data={seen} keyExtractor={entry => entry.id || 'all'} extraData={visible} scrollAnimationEnabled={false}
      initialScrollIndex={selectedRow > 4 ? selectedRow - 2 : undefined}
      style={dropdown ? styles.countryList : styles.choiceList}
      keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={dropdown}
      getItemLayout={(_, index) => ({index, length: choiceHeight, offset: choiceHeight * index})}
      ListEmptyComponent={query ? <Text style={styles.status}>Kategori bulunamadı.</Text> : null}
      renderItem={({item}) => {
        const active = item.id === selected;
        return <View style={dropdown ? null : styles.rule}>
          <TvControl label={item.title} preferred={visible && !needle && active} selected={active}
            onFocus={() => focus('choice:' + item.id)} onPress={() => choose(item)}
            style={focused => [styles.choice, dropdown && active && styles.countryActive, focused && styles.choiceFocus]}>
            <Text numberOfLines={1} style={[styles.choiceText, active && dropdown && styles.accentText]}>{item.title}</Text>
            {item.count != null && <Text style={styles.status}>{formatCount(item.count)}</Text>}
            {active && <Icon name="check" size={17}/>}
          </TvControl>
        </View>;
      }}/>
  </Dialog>;
}

export function ItemDialog({item, favorite, disabled, close, focus, open, inspect, toggle, status}) {
  const [visible, setVisible] = useState(false);
  return <Dialog onClose={close} onShow={() => setVisible(true)} width={370}>
    <DialogHeader title={item.title} close={close} onFocus={() => focus('item-close')}/>
    <Action title={item.kind === 'series' ? 'Bölümler' : 'İzle'} icon="play" preferred={visible}
      onFocus={() => focus('item-play')} onPress={open}/>
    {item.kind !== 'series' && <Action title="İncele" onFocus={() => focus('item-inspect')} onPress={inspect}/>}
    <Action title={favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'} disabled={disabled}
      icon={favorite ? 'heartFill' : 'heart'} accent={favorite} onFocus={() => focus('item-favorite')} onPress={toggle}/>
    {!!status && <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>}
  </Dialog>;
}

const styles = StyleSheet.create({
  focusRing: {borderWidth: 2, borderColor: 'transparent', borderRadius: 8},
  focused: {borderColor: colors.focus},
  disabled: {opacity: 0.46},
  action: {minHeight: 36, minWidth: 36, maxWidth: '100%', alignItems: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 10},
  actionCopy: {flexShrink: 1},
  panel: {backgroundColor: colors.panel},
  field: {backgroundColor: colors.panel},
  quiet: {backgroundColor: 'transparent'},
  primary: {backgroundColor: colors.primary},
  pill: {borderRadius: 24, backgroundColor: colors.panel, paddingHorizontal: 12},
  round: {backgroundColor: 'rgba(16,13,15,0.74)', borderRadius: 24, justifyContent: 'center', paddingHorizontal: 8},
  rail: {minHeight: 43, paddingHorizontal: 11, gap: 11},
  activeMark: {position: 'absolute', left: 0, width: 3, height: 17, borderRadius: 2, backgroundColor: colors.accent},
  label: {fontSize: 14, fontWeight: '600'},
  railLabel: {fontSize: 16, fontWeight: '700'},
  subtitle: {marginTop: 2, fontSize: 11, color: colors.muted},
  count: {color: colors.text, fontSize: 13, fontVariant: ['tabular-nums']},
  scrim: {flex: 1, paddingVertical: 18, backgroundColor: 'rgba(10,9,10,0.70)', alignItems: 'center', justifyContent: 'center'},
  dropdownScrim: {paddingTop: 65, paddingRight: 63, alignItems: 'flex-end', justifyContent: 'flex-start', backgroundColor: 'rgba(10,9,10,0.44)'},
  dialog: {maxWidth: '94%', maxHeight: '100%', gap: 10, padding: 18, backgroundColor: colors.panel, borderColor: '#504951', borderWidth: 1, borderRadius: 16},
  dropdown: {width: 226, padding: 8, borderRadius: 13, gap: 5},
  dialogHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10},
  dialogTitle: {fontSize: 25, fontWeight: '700', color: colors.text, flexShrink: 1},
  dropdownTitle: {fontSize: 14, fontWeight: '700', color: colors.muted, paddingHorizontal: 10, paddingTop: 4},
  dialogActions: {flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4},
  entry: {minHeight: 44, flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderRadius: 8, borderColor: colors.border, backgroundColor: colors.background, gap: 9, paddingHorizontal: 9},
  entryFocused: {borderColor: colors.accent},
  input: {color: colors.text, fontSize: 16, flex: 1, paddingVertical: 5, paddingHorizontal: 0},
  choiceList: {maxHeight: 336},
  countryList: {maxHeight: 336},
  rule: {borderBottomWidth: 1, borderBottomColor: colors.border, height: choiceHeight},
  choice: {height: choiceHeight, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10},
  choiceText: {flex: 1, color: colors.text, fontSize: 15, fontWeight: '500'},
  choiceFocus: {backgroundColor: colors.selected},
  countryActive: {backgroundColor: '#411f2a'},
  accentText: {color: '#ff8393'},
  status: {color: colors.muted, fontSize: 14, fontVariant: ['tabular-nums']},
});
