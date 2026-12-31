import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { isAuthPath, safeAuthReturn } from './lib/auth-routing';

const isProtected = createRouteMatcher(['/dashboard(.*)', '/meetings(.*)', '/summary(.*)', '/recaps(.*)', '/recordings(.*)', '/analytics(.*)', '/webinars(.*)', '/settings(.*)']);

export default clerkMiddleware(async (auth, request) => {
  if (isAuthPath(request.nextUrl.pathname)) {
    const returnValue = request.nextUrl.searchParams.get('redirect_url');
    const destination = safeAuthReturn(returnValue, request.nextUrl.origin);
    const session = await auth();
    if (session.userId) return NextResponse.redirect(new URL(destination, request.nextUrl.origin));
    if (returnValue && returnValue !== destination) {
      const canonical = request.nextUrl.clone();
      canonical.searchParams.set('redirect_url', destination);
      return NextResponse.redirect(canonical);
    }
  }
  if (isProtected(request)) await auth.protect();
}, { signInUrl: '/sign-in', signUpUrl: '/sign-up' });

export const config = {
  matcher: [
    '/((?!recording-renderer(?:/|$)|_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
