import axios from "axios";
import {Agent} from "node:https";
import fs from "fs";
import {logger} from "./Logger.js";
import {messageCounter} from "./ApiConnector.js";
import { DebugSaveToFile } from "./DebugMode.js";
import {yellow} from 'colorette';

const url = process.env.URI+'/api/playlist?hostId=1&date=';
export const votesPath = './mp3/Votes.json';

const api = axios.create({
    httpsAgent: new Agent(),
    headers: {
        'User-Agent': 'Radio-Elektron_SAW_MONITORING v1.0'
    }
});

async function getVotesData(force, data) {
    try {
        // redirect na devapi
        if (global.devAPIEnabled) {
            logger('log', 'DevAPI włączone - używanie local DevAPI', 'getVotesData');
            try {
                const mockResponse = await api.get(`http://localhost:${process.env.PORT || 8080}/dev/api/votes`);
                return mockResponse.data.playlist;
            } catch (e) {
                logger('error', 'DevAPI włączone, ale nie działa. Spadanie spowrotem na API filsza', 'getVotesData');
                // Fall back to real API if DevAPI fails
            }
        }
        
        logger('verbose', 'Sprawdzanie czy jest internet...', 'getVotesData');
        if (messageCounter) {
            logger('warn', 'Brak neta, pomijanie…', 'getVotesData');
            throw new Error('Brak neta, nie można pobrać głosów bo się nida!');
        }
        let date = new Date(); // dzisiaj
        date.setDate(date.getDate() - 1); // wczoraj
        date=date.toLocaleDateString('en-CA'); // YYYY-MM-DD
        if (data) date=data;
        // console.log(data);
        logger('verbose', 'Wysyłanie zapytania do API...', 'getVotesData');
        const res = await api.get(url+date);
        if (global.debugmode === true) {
            DebugSaveToFile('VotesConnector', 'getVotesData', 'response', res.data);
            logger('verbose', `Response z serwera został zrzucony!`, 'getVotesData');
        }

        async function download() {
            logger('verbose', `Zapisywanie pliku ${votesPath}...`, 'getVotesData - download');
            fs.writeFileSync(votesPath, JSON.stringify(res.data.playlist, null, 4));
            if (global.debugmode === true) {
                DebugSaveToFile('VotesConnector', 'getVotesData - download', 'saved_to_file', res.data.playlist);
                logger('verbose', `Zrzucono do pliku zagłosowane piosenki!`, 'getVotesData - download');
            }
        }
        logger('verbose', `Sprawdzanie czy JSON z API istnieje...`, 'getVotesData');
        if (!Array.isArray(res.data?.playlist)) {
            logger('error', 'Głosy nie zwróciły poprawnej listy playlist!1!!', 'getVotesData');
            throw new Error('Nieprawidłowa odpowiedź API głosowania (brak tablicy playlist)');
        }
        logger('verbose', `Sprawdzanie czy nie wymuszono zapisu pliku ${votesPath}...`, 'getVotesData');
        if (force) {
            await download();
            return res.data.playlist;
        }
        logger('verbose', `Sprawdzanie czy JSON z API nie jest pusty...`, 'getVotesData');
        if (res.data.playlist.length === 0) {
            logger('verbose', yellow('JSON z API jest pusty!'), 'getVotesData');
            logger('log', 'Brak danych.', 'getVotesData');
            return 'brak';
        }
        logger('verbose', `Sprawdzanie czy plik ${votesPath} nie istnieje...`, 'getVotesData');
        if (!fs.existsSync(votesPath)) await download();
        logger('verbose', `Sprawdzanie czy plik ${votesPath} nie jest pusty...`, 'getVotesData');
        if (JSON.parse(fs.readFileSync(votesPath)).length === 0) await download();
        logger('verbose', `Sprawdzanie czy data zapisu pliku ${votesPath} jest inna niż data z API...`, 'getVotesData');
        if (JSON.parse(fs.readFileSync(votesPath))[0].created_at !== date) await download();  // tu osobno plik, bo inaczej stary był dalej w zmiennej

        return JSON.parse(fs.readFileSync(votesPath));
    } catch (error) {
        logger('error', `Wystąpił błąd podczas pobierania głosów z API!: ${error}`, 'getVotesData');
        if (global.debugmode === true) {
            DebugSaveToFile('VotesConnector', 'getVotesData', 'error', error);
            logger('verbose', `Stacktrace został zrzucony do debug/`, 'getVotesData');
        }
        throw error;
    }
}

export {getVotesData};