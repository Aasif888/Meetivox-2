'use client';
import { UserButton } from '@clerk/nextjs';
import { workspaceFont } from './workspace-font';

export function WorkspaceAccountButton({ compact = false }: { compact?: boolean }) {
  return <UserButton appearance={{
    // Clerk portals live outside the workspace, so pass the resolved family.
    variables: { fontFamily: workspaceFont.style.fontFamily },
    elements: {
      userButtonPopoverCard: `${workspaceFont.variable} ws-account-typography${compact ? ' meetivox-account-popover' : ''}`,
      ...(compact ? {
        userButtonPopoverMain: 'meetivox-account-popover-main',
        userButtonPopoverFooter: 'meetivox-account-popover-footer',
        userButtonPopoverActionButton: 'meetivox-account-popover-action',
        userButtonPopoverActionButtonText: 'meetivox-account-popover-action-text',
        userButtonPopoverActionButtonIcon: 'meetivox-account-popover-action-icon',
        userPreview: 'meetivox-account-popover-preview',
      } : {}),
    },
  }} />;
}
