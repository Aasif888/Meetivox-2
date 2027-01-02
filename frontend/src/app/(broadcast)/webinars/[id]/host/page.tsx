import { workspaceFont } from '@/components/dashboard/workspace-font';
import { auth } from '@clerk/nextjs/server';
import { WebinarHost } from '@/components/webinars/WebinarDashboard';
import '@/components/dashboard/dashboard.css';
export default async function Page({params}:{params:Promise<{id:string}>}){await auth.protect();return <div className={workspaceFont.variable}><WebinarHost id={(await params).id}/></div>;}
