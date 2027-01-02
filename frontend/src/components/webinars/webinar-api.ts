export type Webinar={calendarUid?:string;id:string;slug:string;title:string;description:string|null;hostName:string|null;scheduledAt:string;timezone:string;durationMinutes:number;maxAttendees:number;recordingEnabled:boolean;speakers:{name:string;bio?:string}[];status:string;startedAt:string|null;endedAt:string|null;registeredCount:number;attendedCount:number;peakAttendees:number;recapPublished:boolean;registrationAvailable?:boolean;hostDisconnected?:boolean;recordingStatus?:string|null};
export type JoinTicket={token:string;serverUrl:string;webinar:Webinar};
export class WebinarError extends Error {constructor(message:string,public status:number){super(message);}}
export async function webinarApi<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 const timeout=AbortSignal.timeout(20000);
 const response=await fetch(`/api/${path}`,{method,cache:'no-store',headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:signal?AbortSignal.any([signal,timeout]):timeout});
 if(!response.headers.get('content-type')?.includes('application/json'))throw new WebinarError('The webinar service is unavailable. Please retry.',503);
 const payload=await response.json();if(!response.ok)throw new WebinarError(payload.message||'The request could not be completed.',response.status);return payload;
}
export const webinarWhen=(w:Pick<Webinar,'scheduledAt'|'timezone'>)=>new Intl.DateTimeFormat(undefined,{dateStyle:'full',timeStyle:'short',timeZone:w.timezone}).format(new Date(w.scheduledAt))+' · '+w.timezone;
export function saveFile(content:Blob,filename:string){const url=URL.createObjectURL(content),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export { calendarFile } from './webinar-calendar';
