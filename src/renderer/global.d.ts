import type { FriendoDesktopApi } from '@shared/types';

declare global {
  interface Window {
    friendoApi: FriendoDesktopApi;
  }
}

export {};
