// noinspection HttpUrlsUsage

import {logger} from "../../modules/Logger.js";
import {DebugSaveToFile} from "../../modules/DebugMode.js";
import axios from "axios";
import * as http from "node:http";
import {sterylizatorIP} from "../../modules/Other.js";

const wzmakURI = `http://${process.env.WZMAK}/cm?cmnd=`;
const mixerURI = `http://${process.env.MIXER}/cm?cmnd=`;

const httpAgent = new http.Agent();
const wzmakApi = createPlugApi('WZMAK_AUTH');
const mixerApi = createPlugApi('MIXER_AUTH');
const TOGGLE_COOLDOWN_MS = 10_000;
const lastToggleTime = {
    wzmak: -Infinity,
    mixer: -Infinity
};
const inFlight = {
    wzmak: false,
    mixer: false
};

function createPlugApi(authEnvName) {
    const headers = {
        'User-Agent': 'Radio-Elektron_SAW_MONITORING v1.0'
    };

    if (process.env.POWER_AUTH === 'true') {
        const token = process.env[authEnvName]?.trim();
        if (!token) {
            logger('warn', `POWER_AUTH jest włączone ale brakuje ${authEnvName} w .env! Trzeba zagonić dział taboretów do roboty!`, 'LocalAPI - power');
        } else {
            headers['Authorization'] = `Basic ${token}`;
        }
    }

    return axios.create({
        httpAgent,
        insecureHTTPParser: true,
        timeout: 5000,
        headers
    });
}

function checkToggleCooldown(plug, req, res) {
    if (inFlight[plug]) {
        res.status(429).send('Wtyczka wtyczkuje już. Poczekaj chwilę.');
        return false;
    }
    const elapsed = performance.now() - lastToggleTime[plug];
    if (elapsed < TOGGLE_COOLDOWN_MS) {
        const remainingSeconds = Math.ceil((TOGGLE_COOLDOWN_MS - elapsed) / 1000);
        logger('warn', `Zablokowano spam przełączania wtyczką (${plug}) od ${sterylizatorIP(req.socket?.remoteAddress || '')} ${req.get('User-Agent')} (pozostało ${remainingSeconds}s)`, `LocalAPI - ${plug}Power`);
        res.set('Retry-After', String(remainingSeconds));
        res.status(429).send(`Zbyt częste przełączanie wtyczki! Odczekaj jeszcze ${remainingSeconds}s.`);
        return false;
    }
    return true;
}

export async function wzmakPower(req, res) {
    try {
        const action = req.query.action;
        if (req.method === 'GET') {
            if (action === 'status') {
                return res.status(200).send(((await wzmakApi.get(wzmakURI + 'status%208')).data.StatusSNS.ENERGY));
            } else {
                return res.status(402).send('nieznanen');
            }
        }
        if (action === 'on' || action === 'off') {
            if (!checkToggleCooldown('wzmak', req, res)) return;
            inFlight.wzmak = true;
            try {
                logger('log', `Otrzymano request od ${sterylizatorIP(req.socket?.remoteAddress || '')} ${req.get('User-Agent')}!`, 'LocalAPI - wzmakPower');
                const cmnd = action === 'on' ? 'POWER%20ON' : 'POWER%20OFF';
                const data = (await wzmakApi.get(wzmakURI + cmnd)).data;
                lastToggleTime.wzmak = performance.now();
                return res.status(200).send(data);
            } finally {
                inFlight.wzmak = false;
            }
        }
        return res.status(402).send('nieznanen');
    } catch (e) {
        if (e.response?.status === 401) {
            logger('error', 'Błąd autoryzacji z wtyczką!!!', 'LocalAPI - wzmakPower');
            return res.status(502).send('Błąd autoryzacji z wtyczką');
        }
        logger('verbose', 'Wystąpił błąd podczas komunikacji z wtyczką', 'LocalAPI - wzmakPower');
        if (global.debugmode === true) {
            DebugSaveToFile('LocalAPI', 'wzmakPower', 'catched_error', e);
            logger('verbose', `Stacktrace został zrzucony do debug/`, 'LocalAPI - wzmakPower');
        }
        return res.status(500).send('Błąd komunikacji z wtyczką; '+e);
    }
}

export async function mixerPower(req, res) {
    try {
        const action = req.query.action;
        if (req.method === 'GET') {
            if (action === 'status') {
                return res.status(200).send(((await mixerApi.get(mixerURI + 'status%208')).data.StatusSNS.ENERGY));
            } else {
                return res.status(402).send('nieznanen');
            }
        }
        if (action === 'on' || action === 'off') {
            if (!checkToggleCooldown('mixer', req, res)) return;
            inFlight.mixer = true;
            try {
                logger('log', `Otrzymano request od ${sterylizatorIP(req.socket?.remoteAddress || '')} ${req.get('User-Agent')}!`, 'LocalAPI - mixerPower');
                const cmnd = action === 'on' ? 'POWER%20ON' : 'POWER%20OFF';
                const data = (await mixerApi.get(mixerURI + cmnd)).data;
                lastToggleTime.mixer = performance.now();
                return res.status(200).send(data);
            } finally {
                inFlight.mixer = false;
            }
        }
        return res.status(402).send('nieznanen');
    } catch (e) {
        if (e.response?.status === 401) {
            logger('error', 'Błąd autoryzacji z wtyczką!!!', 'LocalAPI - mixerPower');
            return res.status(502).send('Błąd autoryzacji z wtyczką');
        }
        logger('verbose', 'Wystąpił błąd podczas komunikacji z wtyczką', 'LocalAPI - mixerPower');
        if (global.debugmode === true) {
            DebugSaveToFile('LocalAPI', 'mixerPower', 'catched_error', e);
            logger('verbose', `Stacktrace został zrzucony do debug/`, 'LocalAPI - mixerPower');
        }
        return res.status(500).send('Błąd komunikacji z wtyczką; '+e);
    }
}