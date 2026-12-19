/* MFPlay provides per-voice volume and codecs without changing the system volume. */
#include <mfplay.h>
typedef struct { IMFPMediaPlayerCallback iface; LONG refs,ready,ended,failed; } DeckSoundCallback;
typedef struct { IMFPMediaPlayer *player; DeckSoundCallback *callback; char id[25]; int loop; float volume; } DeckSound;
static DeckSound deck_sounds[16];
static HMODULE deck_mfplay;
static HRESULT (WINAPI *deck_mfcreate)(LPCWSTR,BOOL,MFP_CREATION_OPTIONS,IMFPMediaPlayerCallback*,HWND,IMFPMediaPlayer**);
static ULONG STDMETHODCALLTYPE sound_addref(IMFPMediaPlayerCallback *self){return (ULONG)InterlockedIncrement(&((DeckSoundCallback*)self)->refs);}
static ULONG STDMETHODCALLTYPE sound_release(IMFPMediaPlayerCallback *self){LONG n=InterlockedDecrement(&((DeckSoundCallback*)self)->refs);if(!n)HeapFree(GetProcessHeap(),0,self);return (ULONG)n;}
static HRESULT STDMETHODCALLTYPE sound_query(IMFPMediaPlayerCallback *self,REFIID iid,void **out){
 if(!out)return E_POINTER;*out=NULL;
 if(IsEqualGUID(iid,&IID_IUnknown)||IsEqualGUID(iid,&IID_IMFPMediaPlayerCallback)){*out=self;sound_addref(self);return S_OK;}return E_NOINTERFACE;
}
static void STDMETHODCALLTYPE sound_event(IMFPMediaPlayerCallback *self,MFP_EVENT_HEADER *event){
 DeckSoundCallback *cb=(DeckSoundCallback*)self;
 if(FAILED(event->hrEvent)||event->eEventType==MFP_EVENT_TYPE_ERROR)InterlockedExchange(&cb->failed,1);
 else if(event->eEventType==MFP_EVENT_TYPE_MEDIAITEM_SET||event->eEventType==MFP_EVENT_TYPE_POSITION_SET)InterlockedExchange(&cb->ready,1);
 else if(event->eEventType==MFP_EVENT_TYPE_PLAYBACK_ENDED)InterlockedExchange(&cb->ended,1);
}
static IMFPMediaPlayerCallbackVtbl sound_vtable={sound_query,sound_addref,sound_release,sound_event};
static void sound_stop(DeckSound *v){
 if(v->player){IMFPMediaPlayer_Shutdown(v->player);IMFPMediaPlayer_Release(v->player);}
 if(v->callback)sound_release(&v->callback->iface);memset(v,0,sizeof(*v));
}
static void sound_tick(void){
 for(int i=0;i<16;i++){DeckSound *v=&deck_sounds[i];if(!v->player)continue;
  if(InterlockedExchange(&v->callback->failed,0)){puts("{\"type\":\"error\",\"code\":\"sound_unavailable\"}");sound_stop(v);fflush(stdout);continue;}
  if(InterlockedExchange(&v->callback->ready,0)){if(FAILED(IMFPMediaPlayer_SetVolume(v->player,v->volume))||FAILED(IMFPMediaPlayer_Play(v->player)))InterlockedExchange(&v->callback->failed,1);}
  if(InterlockedExchange(&v->callback->ended,0)){
   if(v->loop){PROPVARIANT position={0};position.vt=VT_I8;position.hVal.QuadPart=0;if(FAILED(IMFPMediaPlayer_SetPosition(v->player,&MFP_POSITIONTYPE_100NS,&position)))InterlockedExchange(&v->callback->failed,1);}
   else{printf("{\"type\":\"sound-state\",\"id\":\"%s\",\"playing\":false}\n",v->id);sound_stop(v);fflush(stdout);}
  }
 }
}
/* The sound's key or deck was deleted: stop its voices (nothing could stop a loop any more). */
static void sound_stop_command(const char *json){
 char id[25]={0};if(!string_value(json,"id",id,sizeof(id))||!id[0])return;
 for(int i=0;i<16;i++)if(deck_sounds[i].player&&!strcmp(deck_sounds[i].id,id))sound_stop(&deck_sounds[i]);
}
static void sound_command(const char *json){
 char id[25],file[4097],mode[16];wchar_t wide[4097];double volume=number(json,"volume",1);
 if(!string_value(json,"id",id,sizeof(id))||!id[0]||!string_value(json,"file",file,sizeof(file))||!string_value(json,"mode",mode,sizeof(mode))||volume<0||volume>1)return;
 for(const char *p=id;*p;p++)if(!((*p>='A'&&*p<='Z')||(*p>='a'&&*p<='z')||(*p>='0'&&*p<='9')||*p=='-'||*p=='_'))return;
 if(!((strlen(file)>3&&file[1]==':'&&(file[2]=='\\'||file[2]=='/'))||!strncmp(file,"\\\\",2))||!MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,file,-1,wide,4097))return;
 if(strcmp(mode,"play")&&strcmp(mode,"toggle")&&strcmp(mode,"loop"))return;
 sound_tick();int stopped=0;
 if(strcmp(mode,"play"))for(int i=0;i<16;i++)if(deck_sounds[i].player&&!strcmp(deck_sounds[i].id,id)){sound_stop(&deck_sounds[i]);stopped=1;}
 /* A second press stops a toggled or looping sound (a loop plays until pressed again). */
 if(stopped){printf("{\"type\":\"sound-state\",\"id\":\"%s\",\"playing\":false}\n",id);return;}
 if(!audio_init())goto fail;
 if(!deck_mfplay){deck_mfplay=LoadLibraryExW(L"mfplay.dll",NULL,LOAD_LIBRARY_SEARCH_SYSTEM32);if(deck_mfplay)deck_mfcreate=(void*)GetProcAddress(deck_mfplay,"MFPCreateMediaPlayer");}
 if(!deck_mfcreate)goto fail;
 for(int i=0;i<16;i++)if(!deck_sounds[i].player){
  DeckSound *v=&deck_sounds[i];v->callback=HeapAlloc(GetProcessHeap(),HEAP_ZERO_MEMORY,sizeof(DeckSoundCallback));if(!v->callback)goto fail;
  v->callback->iface.lpVtbl=&sound_vtable;v->callback->refs=1;v->loop=!strcmp(mode,"loop");v->volume=(float)volume;snprintf(v->id,sizeof(v->id),"%s",id);
  IMFPMediaItem *item=NULL;
  HRESULT hr=deck_mfcreate(NULL,FALSE,MFP_OPTION_FREE_THREADED_CALLBACK,&v->callback->iface,NULL,&v->player);
  if(SUCCEEDED(hr))hr=IMFPMediaPlayer_CreateMediaItemFromURL(v->player,wide,TRUE,0,&item);
  if(SUCCEEDED(hr))hr=IMFPMediaPlayer_SetMediaItem(v->player,item);
  if(item)IMFPMediaItem_Release(item);
  if(FAILED(hr)){sound_stop(v);goto fail;}
  printf("{\"type\":\"sound-state\",\"id\":\"%s\",\"playing\":true}\n",id);return;
 }
 fail: puts("{\"type\":\"error\",\"code\":\"sound_unavailable\"}");
}
static void sound_shutdown(void){for(int i=0;i<16;i++)sound_stop(&deck_sounds[i]);/* MF may still release callbacks on worker threads; leave its DLL loaded until process exit. */}
