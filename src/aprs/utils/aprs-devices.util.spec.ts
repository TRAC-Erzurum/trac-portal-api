import { deviceByMicE, deviceByTocall } from './aprs-devices.util';

describe('APRS device identification', () => {
  it('matches the destination exactly, then by wildcard', () => {
    expect(deviceByTocall('APRFGB')?.model).toBe('APRS LoRa Pager');
    expect(deviceByTocall('APK102')?.model).toBe('TM-D700');
    expect(deviceByTocall('ZZZZZZ')).toBeNull();
  });

  it('matches Mic-E comments by suffix and by legacy prefix and suffix', () => {
    expect(deviceByMicE('`hello_"')?.device.model).toBe('FTM-350');
    expect(deviceByMicE('>hello=')?.device.model).toBe('TH-D72');
    expect(deviceByMicE('>hello')?.device.model).toBe('TH-D7');
    expect(deviceByMicE('hello')).toBeNull();
  });
});
