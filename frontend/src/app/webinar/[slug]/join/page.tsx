import { WebinarPublic } from '@/components/webinars/WebinarPublic';
import '@/components/dashboard/dashboard.css';
export const dynamic='force-dynamic';
export const metadata={referrer:'no-referrer'};
export default async function Page({params}:{params:Promise<{slug:string}>}){return <WebinarPublic slug={(await params).slug} join/>;}
