// Sambungan langsung ke receiver RTK yang mengirim NMEA: Web Serial atau Bluetooth LE.
import { nmeaReader } from './instruments.js';

const BLE = ['6e400001-b5a3-f393-e0a9-e50e24dcca9e', '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb', '49535343-fe7d-4ae5-8fa9-9fafd205e455'];
export const canSerial = () => 'serial' in navigator;
export const canBle = () => 'bluetooth' in navigator;

export async function connectSerial(baudRate, onFix, onEnd) {
  const port = await navigator.serial.requestPort(); await port.open({ baudRate });
  const feed = nmeaReader(onFix), dec = new TextDecoder(); let stop = false, reader;
  (async () => {
    try { while (!stop && port.readable) { reader = port.readable.getReader(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; feed(dec.decode(value, { stream: true })); } } finally { reader.releaseLock(); } if (stop) break; } } catch (e) { console.warn(e); }
    await port.close().catch(() => {}); onEnd(stop);
  })();
  return { name: 'Serial', close: () => { stop = true; reader?.cancel().catch(() => {}); } };
}
export async function connectBle(onFix, onEnd) {
  const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE });
  const feed = nmeaReader(onFix), dec = new TextDecoder(); let stop = false;
  dev.addEventListener('gattserverdisconnected', () => onEnd(stop), { once: true });
  const srv = await dev.gatt.connect(); let ok = 0;
  try {
    for (const s of await srv.getPrimaryServices()) for (const c of await s.getCharacteristics()) if (c.properties.notify) {
      await c.startNotifications(); c.addEventListener('characteristicvaluechanged', (e) => feed(dec.decode(e.target.value, { stream: true }))); ok++;
    }
  } catch (e) { console.warn(e); }
  if (!ok) { stop = true; srv.disconnect(); throw new Error('Alat ini tidak membuka data NMEA lewat Bluetooth LE'); }
  return { name: dev.name || 'Bluetooth', close: () => { stop = true; srv.disconnect(); } };
}
