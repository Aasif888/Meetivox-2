import { WebinarPublic } from '@/components/webinars/WebinarPublic';
import '@/components/dashboard/dashboard.css';
export default async function Page({params}:{params:Promise<{slug:string}>}){return <WebinarPublic slug={(await params).slug}/>;}
