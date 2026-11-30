import React,{useState} from 'react';
import {Pressable,Text,View,Image} from 'react-native';
import {markLibrary} from './timing';
export const ink='#f5f5f6', muted='#a7a8af', panel='#17181e';
export function Title({children,size=28}) {return <Text numberOfLines={2} style={{color:ink,fontSize:size,fontWeight:'700'}}>{children}</Text>;}
export function Copy({children}) {return <Text style={{color:muted,fontSize:16,lineHeight:23}}>{children}</Text>;}
export function Button({children,onPress,selected,preferred,disabled}) {
  const [focus,set]=useState(false);
  return <Pressable hasTVPreferredFocus={!!preferred} disabled={disabled} onFocus={()=>set(true)} onBlur={()=>set(false)} onPress={onPress}
    style={{alignSelf:'flex-start',maxWidth:'100%',backgroundColor:focus?ink:selected?'#2a2b32':panel,borderColor:focus?'#fff':'transparent',borderWidth:2,borderRadius:18,paddingHorizontal:13,paddingVertical:6,opacity:disabled?.5:1}}>
    <Text numberOfLines={1} style={{color:focus?'#101115':ink,fontSize:15,fontWeight:'600'}}>{children}</Text></Pressable>;
}
export function Poster({item,onPress,preferred,onFocus}) {
  const [focus,set]=useState(false);
  return <Pressable onLayout={()=>markLibrary('row')} accessibilityLabel={item.title} hasTVPreferredFocus={preferred} onPress={onPress} onFocus={()=>{set(true);onFocus?.();}} onBlur={()=>set(false)}
    style={{width:104,margin:4,padding:3,borderRadius:9,borderWidth:2,borderColor:focus?ink:'transparent',backgroundColor:focus?'#292a32':'transparent'}}>
    <View style={{width:'100%',aspectRatio:2/3,borderRadius:5,overflow:'hidden',backgroundColor:panel,justifyContent:'center'}}>
    {item.art?<Image onLoad={()=>markLibrary('art')} source={{uri:item.art}} resizeMode={item.kind==='live'?'contain':'cover'} style={{width:'100%',height:'100%'}}/>:<Text numberOfLines={4} style={{color:muted,textAlign:'center'}}>{item.title}</Text>}</View>
    <Text numberOfLines={1} style={{color:ink,fontSize:13,marginTop:5}}>{item.title}</Text></Pressable>;
}
export const Logo=()=> <Image accessibilityLabel="Flixify Pro" source={require('../assets/flixify_logo.png')} resizeMode="contain" style={{width:104,height:32}}/>;
export const field={color:ink,backgroundColor:panel,borderRadius:8,padding:10,fontSize:18,minWidth:230};
