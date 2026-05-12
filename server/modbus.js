const net = require('net');
const jsmodbus = require('jsmodbus');

// Store active connections
const connections = {};

function connectToDevice(deviceId, host, port = 502, unitId = 1) {
  return new Promise((resolve, reject) => {
    if (connections[deviceId]) {
      connections[deviceId].socket.destroy();
      delete connections[deviceId];
    }

    const socket = new net.Socket();
    const client = new jsmodbus.client.TCP(socket, unitId);

    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Connection timeout to ${host}:${port}`));
    }, 5000);

    socket.connect({ host, port }, () => {
      clearTimeout(timeout);
      connections[deviceId] = { socket, client, host, port, unitId, connected: true };
      resolve({ connected: true, host, port });
    });

    socket.on('error', (err) => {
      clearTimeout(timeout);
      connections[deviceId] = { socket, client, host, port, unitId, connected: false, error: err.message };
      reject(new Error(err.message));
    });

    socket.on('close', () => {
      if (connections[deviceId]) {
        connections[deviceId].connected = false;
      }
    });
  });
}

function disconnectDevice(deviceId) {
  if (connections[deviceId]) {
    connections[deviceId].socket.destroy();
    delete connections[deviceId];
    return true;
  }
  return false;
}

function getConnectionStatus(deviceId) {
  const conn = connections[deviceId];
  if (!conn) return { connected: false };
  return { connected: conn.connected, host: conn.host, port: conn.port, unitId: conn.unitId };
}

function getAllConnections() {
  return Object.entries(connections).map(([id, c]) => ({
    deviceId: id,
    connected: c.connected,
    host: c.host,
    port: c.port,
    unitId: c.unitId
  }));
}

// Read coils (function code 01) — digital outputs
async function readCoils(deviceId, address, count = 1) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  const resp = await conn.client.readCoils(address, count);
  return resp.response.body.valuesAsArray;
}

// Read discrete inputs (function code 02) — digital inputs
async function readDiscreteInputs(deviceId, address, count = 1) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  const resp = await conn.client.readDiscreteInputs(address, count);
  return resp.response.body.valuesAsArray;
}

// Read holding registers (function code 03) — analog / integer values
async function readHoldingRegisters(deviceId, address, count = 1) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  const resp = await conn.client.readHoldingRegisters(address, count);
  return resp.response.body.valuesAsArray;
}

// Read input registers (function code 04)
async function readInputRegisters(deviceId, address, count = 1) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  const resp = await conn.client.readInputRegisters(address, count);
  return resp.response.body.valuesAsArray;
}

// Write single coil (function code 05)
async function writeSingleCoil(deviceId, address, value) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  await conn.client.writeSingleCoil(address, value);
  return { ok: true };
}

// Write single register (function code 06)
async function writeSingleRegister(deviceId, address, value) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  await conn.client.writeSingleRegister(address, value);
  return { ok: true };
}

// Write multiple coils (function code 15)
async function writeMultipleCoils(deviceId, address, values) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  await conn.client.writeMultipleCoils(address, values);
  return { ok: true };
}

// Write multiple registers (function code 16)
async function writeMultipleRegisters(deviceId, address, values) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');
  await conn.client.writeMultipleRegisters(address, values);
  return { ok: true };
}

// Scan — read a batch of coils + registers at once for live monitoring
async function scanDevice(deviceId, coilStart = 0, coilCount = 16, regStart = 0, regCount = 16) {
  const conn = connections[deviceId];
  if (!conn || !conn.connected) throw new Error('Device not connected');

  const results = {};

  try {
    const coils = await conn.client.readCoils(coilStart, coilCount);
    results.coils = coils.response.body.valuesAsArray;
    results.coilStart = coilStart;
  } catch(e) { results.coils = []; results.coilError = e.message; }

  try {
    const regs = await conn.client.readHoldingRegisters(regStart, regCount);
    results.registers = regs.response.body.valuesAsArray;
    results.regStart = regStart;
  } catch(e) { results.registers = []; results.regError = e.message; }

  return results;
}

module.exports = {
  connectToDevice,
  disconnectDevice,
  getConnectionStatus,
  getAllConnections,
  readCoils,
  readDiscreteInputs,
  readHoldingRegisters,
  readInputRegisters,
  writeSingleCoil,
  writeSingleRegister,
  writeMultipleCoils,
  writeMultipleRegisters,
  scanDevice
};