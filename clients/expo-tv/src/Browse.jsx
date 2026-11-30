import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Alert,BackHandler,FlatList,Image,ScrollView,TextInput,View} from 'react-native';
import {categories,episodes,fold,items,kinds,media} from './catalog.mjs';
import {catalogRequest} from './network';
import {Title,Copy,Logo,Button,Poster,field} from './ui';
import {beginPlayback,readTimes} from './timing';
import Player from './Player';
const menu={home:'Ana Sayfa',live:'Canlı TV',movie:'Filmler',series:'Diziler',search:'Ara'};
export default function Browse({source,logout,recheck}){
  const [tab,select]=useState('home'),[group,choose]=useState(null),[version,retry]=useState(0);
  const [data,setData]=useState({}),[detail,inspect]=useState(null),[playing,play]=useState(null);
  const [query,type]=useState(''),[parts,setParts]=useState([]),[detailError,note]=useState('');
  const [search,setSearch]=useState([]),[searchStatus,setSearchStatus]=useState('');
  const [restore,setRestore]=useState(null);
  const cache=useMemo(()=>new Map(),[source]), lastFocus=useRef(null);
  const kind=tab==='home'?'movie':tab;
  async function cached(key,load){
    if(!cache.has(key)) cache.set(key,load().catch(e=>{cache.delete(key);throw e;}));
    return cache.get(key);
  }
  const listGroups=k=>cached(k,async()=>categories(source,k,await catalogRequest(source,kinds[k][1])));
  const listItems=(k,g)=>cached(k+':'+g.id,async()=>items(source,k,g,await catalogRequest(source,kinds[k][2],{category_id:g.id})));
  useEffect(()=>{
    if(kind==='search')return;
    let active=true;
    setData({});
    (async()=>{
      const groups=await listGroups(kind);
      let g=group||groups[0],rows=[];
      for(const candidate of group?[group]:groups){
        rows=await listItems(kind,candidate);g=candidate;
        if(rows.length)break;
      }
      if(active)setData({groups,g,rows});
    })().catch(e=>{if(active)setData({error:e.message});});
    return ()=>{active=false;};
  },[source,kind,group,version]);
  useEffect(()=>{
    if(tab!=='search')return;
    let active=true;
    setSearch([]);setSearchStatus('');
    const wanted=fold(query.trim());
    if(wanted.length<2)return;
    const timer=setTimeout(async()=>{
      setSearchStatus('Katalog aranıyor…');
      try{
        const found=[],seen=new Set();
        for(const k of Object.keys(kinds)){
          if(!active)return;
          const all=await cached('search:'+k,async()=>{
            const groups=await listGroups(k);
            const raw=await catalogRequest(source,kinds[k][2]);
            if(!Array.isArray(raw))throw Error('Arama kataloğu alınamadı.');
            const buckets=new Map();
            for(const r of raw){const id=String(r?.category_id);if(!buckets.has(id))buckets.set(id,[]);buckets.get(id).push(r);}
            return groups.flatMap(g=>items(source,k,g,buckets.get(g.id)||[]));
          });
          if(!active)return;
          for(const i of all){const id=i.kind+':'+i.id;if(!seen.has(id)&&fold(i.title).includes(wanted)){seen.add(id);found.push(i);}}
          setSearch([...found]);
        }
        if(active)setSearchStatus(found.length?found.length+' sonuç':'Sonuç bulunamadı.');
      }catch(e){if(active)setSearchStatus(e.message);}
    },450);
    return ()=>{active=false;clearTimeout(timer);};
  },[source,tab,query,version]);
  useEffect(()=>{
    let active=true;setParts([]);note('');
    if(detail?.kind==='series'){
      catalogRequest(source,'get_series_info',{series_id:detail.id}).then(raw=>episodes(source,detail,raw))
        .then(list=>{if(active){setParts(list);if(!list.length)note('Bölüm bulunamadı.');}})
        .catch(e=>{if(active)note(e.message);});
    }
    return ()=>{active=false;};
  },[detail,version,source]);
  function back(){
    if(playing){play(null);return true;}
    if(detail){inspect(null);setRestore(lastFocus.current);return true;}
    if(tab!=='home'){select('home');choose(null);return true;}
    return false;
  }
  useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',back);return ()=>sub.remove();},[detail,playing,tab]);
  function start(i){try{beginPlayback();play({uri:media(source,i),title:i.title,live:i.kind==='live'});}catch(e){note(e.message);}}
  const rows=tab==='search'?search:data.rows||[];
  const hero=data.rows?.[0];
  return <View style={{flex:1}}>
    <View style={{flex:1,flexDirection:'row',display:detail||playing?'none':'flex'}}>
      <View style={{width:142,paddingLeft:14,paddingVertical:22,borderRightWidth:1,borderColor:'#23242b',gap:9}}><Logo/>
        {Object.entries(menu).map(([k,v])=><Button key={k} selected={tab===k} onPress={()=>{select(k);choose(null);setRestore(null);}}>{v}</Button>)}
        <Button onPress={()=>Alert.alert('Bu cihazdaki süreler',readTimes())}>Test bilgisi</Button>
        <Button onPress={logout}>Çıkış yap</Button></View>
      <View style={{flex:1,paddingHorizontal:20,paddingVertical:16,gap:8}}>
        <Title>{menu[tab]}</Title>
        {tab==='search'?<><TextInput style={field} placeholder="Film, kanal veya dizi ara" value={query} onChangeText={type} placeholderTextColor="#999"/><Copy>{searchStatus||'En az iki harf gir.'}</Copy></>:
        data.error?<><Copy>{data.error}</Copy><Button onPress={()=>retry(version+1)}>Yeniden dene</Button><Button onPress={recheck}>Hattı doğrula</Button></>:
        !data.rows?<Copy>Kategoriler yükleniyor…</Copy>:<>
        {tab==='home'&&hero&&<View style={{height:92,flexDirection:'row',backgroundColor:'#14151b',borderRadius:10,overflow:'hidden',alignItems:'center'}}>
          <View style={{flex:1,paddingHorizontal:16}}><Copy>{hero.category}</Copy><Title size={23}>{hero.title}</Title></View>
          {!!hero.art&&<Image source={{uri:hero.art}} resizeMode="cover" style={{width:92,height:92}}/>}</View>}
        <View style={{height:39}}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:6}}>
          {data.groups.map(g=><Button key={g.id} selected={g.id===data.g?.id} onPress={()=>choose(g)}>{g.name}</Button>)}</ScrollView></View>
        {!rows.length&&<Copy>Bu kategoride gösterilecek içerik yok.</Copy>}</>}
        <FlatList key={tab} numColumns={4} data={rows} keyExtractor={i=>i.kind+':'+i.id} initialNumToRender={8} windowSize={5} extraData={restore}
          renderItem={({item})=><Poster item={item} preferred={restore===item.kind+item.id} onFocus={()=>{lastFocus.current=item.kind+item.id;}} onPress={()=>{lastFocus.current=item.kind+item.id;inspect(item);}}/>}/>
      </View></View>
    {detail&&!playing&&<View style={{flex:1,flexDirection:'row',padding:32,gap:28}}>
      {!!detail.art&&<Image source={{uri:detail.art}} resizeMode="contain" style={{width:'26%',height:'92%'}}/>}
      <ScrollView style={{flex:1}} contentContainerStyle={{gap:10}}><Copy>{detail.category}</Copy><Title>{detail.title}</Title>
        {!!detail.description&&<Copy>{detail.description}</Copy>}
        {detail.kind==='series'?parts.map(i=><Button key={i.id} onPress={()=>start(i)}>{i.title}</Button>):<Button preferred onPress={()=>start(detail)}>İzle</Button>}
        {!!detailError&&<><Copy>{detailError}</Copy><Button onPress={()=>retry(version+1)}>Tekrar dene</Button></>}
        <Button onPress={back}>Geri</Button>
      </ScrollView></View>}
    {playing&&<Player {...playing} close={back}/>}
  </View>;
}
