import { describe, it, expect, vi, beforeEach } from 'vitest';

const listeners: Record<string, (n: any) => any> = {};
const schedule = vi.fn();
let platform = 'ios';
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => platform, isNativePlatform: () => true } }));
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: { addListener: vi.fn(async (e: string, cb: any) => { listeners[e] = cb; return { remove: vi.fn() }; }) } }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { schedule, addListener: vi.fn(async () => ({ remove: vi.fn() })), createChannel: vi.fn(), deleteChannel: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: vi.fn() }));

describe('foreground push presentation', () => {
  beforeEach(() => { vi.resetModules(); schedule.mockClear(); });
  it('iOS does not schedule a duplicate local notification', async () => {
    platform = 'ios';
    const mod: any = await import('@/services/pushService');
    await mod.setupPushListeners?.(vi.fn());
    await listeners['pushNotificationReceived']({ title: '10-0', data: { android_channel_id: 'alerts_fire' } });
    expect(schedule).not.toHaveBeenCalled();
  });
  it('Android keeps the local notification on the fire channel', async () => {
    platform = 'android';
    const mod: any = await import('@/services/pushService');
    await mod.setupPushListeners?.(vi.fn());
    await listeners['pushNotificationReceived']({ title: '10-0', data: { android_channel_id: 'alerts_fire' } });
    expect(schedule.mock.calls[0][0].notifications[0]).toMatchObject({ channelId: 'alerts_fire', sound: 'tone_fire.mp3' });
  });
});
