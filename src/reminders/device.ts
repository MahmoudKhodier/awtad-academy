import AsyncStorage from '@react-native-async-storage/async-storage'
import {File,Paths} from 'expo-file-system'
import * as Notifications from 'expo-notifications'
import * as Sharing from 'expo-sharing'
import {Platform} from 'react-native'
import {clockAt,timeLabel,uid} from '../core/time'
import {eventTitle} from './model'
import {alertAt,createScheduler,owned} from './scheduler'

const channelIds={lesson:'awtad-lessons',report:'awtad-reports'}
const channels=Platform.OS==='android'&&Number(Platform.Version)>=26

Notifications.setNotificationHandler({
  async handleNotification({request}){
    const show=owned(request.identifier)||request.content.data?.awtadUpdate===1
    return {shouldShowBanner:show,shouldShowList:show,shouldPlaySound:show,shouldSetBadge:false}
  }
})

export const scheduler=createScheduler({
  read:key=>AsyncStorage.getItem(key),
  write:(key,value)=>AsyncStorage.setItem(key,value),
  async allowed(ask,lang,kind){
    const channelId=channelIds[kind]
    if(channels&&ask){
      await Notifications.setNotificationChannelAsync(channelId,{
        name:kind==='report'?(lang==='ar'?'تذكير التقارير':'Report reminders'):
          (lang==='ar'?'تذكير الحصص':'Lesson reminders'),
        importance:Notifications.AndroidImportance.DEFAULT,
        lockscreenVisibility:Notifications.AndroidNotificationVisibility.PRIVATE,
        showBadge:false
      })
    }
    let permission=await Notifications.getPermissionsAsync()
    if(ask&&!permission.granted&&permission.canAskAgain){
      permission=await Notifications.requestPermissionsAsync({ios:{allowAlert:true,allowSound:true,allowBadge:false}})
    }
    if(!permission.granted&&(kind==='report'||permission.ios?.status!==Notifications.IosAuthorizationStatus.PROVISIONAL))return false
    if(channels){
      const channel=await Notifications.getNotificationChannelAsync(channelId)
      if(!channel||channel.importance===Notifications.AndroidImportance.NONE)return false
    }
    return true
  },
  async pending(){
    return (await Notifications.getAllScheduledNotificationsAsync()).map(r=>r.identifier)
  },
  cancel:id=>Notifications.cancelScheduledNotificationAsync(id),
  async schedule(identifier,start,lang,kind){
    const report=kind==='report'
    const title=report?(lang==='ar'?'أوتاد':'Awtad'):eventTitle(lang)
    const time=timeLabel(clockAt(new Date(start)).time,lang)
    const body=report?(lang==='ar'?'راجع تقارير الحصص المتبقية.':'Check for unfinished lesson reports.'):
      (lang==='ar'?'موعد الحصة '+time+' بتوقيت القاهرة':'Starts at '+time+' Cairo time')
    await Notifications.scheduleNotificationAsync({
      identifier,
      content:{title,body,sound:'default'},
      trigger:{
        type:Notifications.SchedulableTriggerInputTypes.DATE,
        date:new Date(alertAt(kind,start)),
        ...(channels?{channelId:channelIds[kind]}:{})
      }
    })
  }
})

export async function exportCalendar(text:string,title:string){
  if(!await Sharing.isAvailableAsync())throw new Error('SHARE_UNAVAILABLE')
  const file=new File(Paths.cache,uid('awtad')+'.ics')
  try{
    file.write(text)
    await Sharing.shareAsync(file.uri,{mimeType:'text/calendar',UTI:'com.apple.ical.ics',dialogTitle:title})
  }finally{
    // Some Android recipients open the shared URI after the chooser returns.
    setTimeout(()=>{try{if(file.exists)file.delete()}catch{/* OS-managed cache */}},60_000)
  }
}
