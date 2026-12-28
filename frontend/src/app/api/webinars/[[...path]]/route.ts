import { webinarProxy } from '@/lib/webinar-proxy';
async function proxy(r:Request,c:{params:Promise<{path?:string[]}>}){return webinarProxy(r,(await c.params).path||[]);}
export const GET=proxy;export const POST=proxy;export const PATCH=proxy;export const DELETE=proxy;
