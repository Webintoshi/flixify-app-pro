import React,{useEffect,useRef,useState} from 'react';
import {Pressable,Text,View,Image} from 'react-native';
import {markLibrary} from './timing';
export const ink='#f5f5f6', muted='#a7a8af', panel='#17181e';
export function Title({children,size=28}) {return <Text numberOfLines={2} style={{color:ink,fontSize:size,fontWeight:'700'}}>{children}</Text>;}
export function Copy({children}) {return <Text style={{color:muted,fontSize:16,lineHeight:23}}>{children}</Text>;}
function usePreferredTVFocus(preferred){
  const ref=useRef(null);
  useEffect(()=>{
    if(!preferred)return;
    const frame=requestAnimationFrame(()=>ref.current?.requestTVFocus?.());
    return ()=>cancelAnimationFrame(frame);
  },[preferred]);
  return ref;
}
export function Button({children,onPress,selected,preferred,disabled,onFocus,navigation,icon}) {
  const [focus,set]=useState(false);
  const target=usePreferredTVFocus(preferred&&!disabled);
  return <Pressable ref={target} accessibilityRole="button" accessibilityLabel={typeof children==='string'?children:undefined} accessibilityState={{selected:!!selected,disabled:!!disabled}}
    hasTVPreferredFocus={!!preferred&&!disabled} disabled={disabled} onFocus={()=>{set(true);onFocus?.();}} onBlur={()=>set(false)} onPress={onPress}
    style={{alignSelf:navigation?'stretch':'flex-start',maxWidth:'100%',minHeight:navigation?44:39,flexDirection:'row',alignItems:'center',gap:7,backgroundColor:focus?ink:selected?'#3a2750':navigation?'transparent':panel,borderColor:focus?'#fff':'transparent',borderWidth:2,borderRadius:8,paddingHorizontal:navigation?7:11,paddingVertical:5,opacity:disabled?.5:1}}>
    {!!icon&&<Text importantForAccessibility="no" style={{width:19,textAlign:'center',color:focus?'#101115':'#dbcbf1',fontSize:19,fontWeight:'700'}}>{icon}</Text>}
    <Text numberOfLines={1} style={{color:focus?'#101115':ink,fontSize:15,fontWeight:'600'}}>{children}</Text></Pressable>;
}
export function Poster({item,width=104,onPress,onDetails,preferred,onFocus}) {
  const [focus,set]=useState(false);
  const [brokenArt,setBrokenArt]=useState(false);
  useEffect(()=>setBrokenArt(false),[item.art]);
  const live=item.kind==='live';
  const target=usePreferredTVFocus(preferred);
  return <Pressable ref={target} onLayout={()=>markLibrary('row')} accessibilityRole="button" accessibilityLabel={item.title} accessibilityHint={onDetails?"Ayrıntılar için OK tuşuna basılı tut":undefined} onLongPress={onDetails} hasTVPreferredFocus={!!preferred} onPress={onPress} onFocus={()=>{set(true);onFocus?.();}} onBlur={()=>set(false)}
    style={{width,margin:4,padding:3,borderRadius:9,borderWidth:3,borderColor:focus?ink:'transparent',backgroundColor:focus?'#292a32':'transparent'}}>
    <View style={{width:'100%',aspectRatio:live?16/9:2/3,borderRadius:5,overflow:'hidden',backgroundColor:panel,justifyContent:'center'}}>
    {item.art&&!brokenArt?<Image onError={()=>setBrokenArt(true)} onLoad={()=>markLibrary('art')} source={{uri:item.art}} resizeMode={live?'contain':'cover'} fadeDuration={0} style={{width:'100%',height:'100%'}}/>:<Text numberOfLines={3} style={{color:muted,textAlign:'center',padding:4}}>{item.title}</Text>}</View>
    <Text numberOfLines={2} style={{color:ink,fontSize:15,marginTop:5}}>{item.title}</Text></Pressable>;
}
export const Logo=()=> <Image accessibilityLabel="Flixify Pro" source={require('../assets/flixify_logo.png')} resizeMode="contain" style={{width:104,height:32}}/>;
export const field={color:ink,backgroundColor:panel,borderRadius:8,padding:10,fontSize:18,minWidth:230};
