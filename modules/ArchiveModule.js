import * as fs from "fs";
import {logger} from "./Logger.js";
import {parseFile} from "music-metadata";
import * as path from "node:path";
import {yellow} from "colorette";
import {getPlaylistName} from "./MusicPlayer.js";
import {DebugSaveToFile} from './DebugMode.js';
import {pathSecurityChecker} from "./Other.js";

const archdir = process.env.ARCHIVE_DIR || './mp3/Archive';

function getArchiveRelativePath(filePath) {
    try {
        const archiveRoot = path.resolve(archdir);
        const fullPath = path.resolve(filePath);
        return path.relative(archiveRoot, fullPath).replace(/\\/g, '/');
    } catch (err) {
        return filePath;
    }
}

function initArchive() {
    logger('verbose', `Sprawdzanie czy katalog archiwum istnieje: ${archdir}`, 'initArchive');
    if(!fs.existsSync(archdir)) {
        logger('warn', 'Katalog archiwum nie istnieje, tworzenie katalogu…', 'initArchive');
        logger('verbose', 'Tworzenie katalogu archiwum z recursive: true', 'initArchive');
        fs.mkdirSync(archdir, { recursive: true });
        logger('verbose', 'Dzwonienie do initArchive po utworzeniu katalogu', 'initArchive');
        return initArchive();
    }
    logger('verbose', 'Katalog archiwum istnieje, pobieranie pełnej ścieżki', 'initArchive');
    const fullPath = fs.realpathSync(archdir);
    logger('log', 'Wczytywanie Archiwum…', 'initArchive');
    logger('verbose', `Archiwum znajduje się w: '${fullPath}'`, 'initArchive');
    logger('verbose', 'Odczytywanie plików w katalogu archiwum', 'initArchive');
    const files = fs.readdirSync(archdir);
    logger('verbose', `Znaleziono ${files.length} plików w archiwum`, 'initArchive');
    if (files.length === 0) {
        logger('warn', 'Archiwum jest puste :c', 'initArchive');
    } else {
        logger('log', `Archiwum posiada: ${files.length} plików`, 'initArchive');
    }
}

async function copyToArchive(path_to_copy) {
    try {
        logger('verbose', 'Sprawdzanie czy podana ścieżka jest plikiem', 'copyToArchive');
        if ((await fs.promises.stat(path_to_copy)).isFile()) {
            logger('verbose', 'Ścieżka jest plikiem, kopiowanie pojedynczego pliku', 'copyToArchive');
            const file = path_to_copy.split('/').pop();
            const destPath = `${archdir}/${file}`;
            logger('verbose', `Sprawdzanie czy plik ${file} już istnieje w archiwum`, 'copyToArchive');
            if (fs.existsSync(destPath)) {
                logger('log', `Plik ${path_to_copy} istnieje w archiwum.`, 'copyToArchive');
                return { ok: true, skipped: true };
            }
            logger('verbose', `Kopiowanie pliku ${file} do archiwum`, 'copyToArchive');
            await fs.promises.copyFile(path_to_copy, destPath);
            logger('log', `Skopiowano plik ${path_to_copy} do archiwum.`, 'copyToArchive');
            return { ok: true };
        }
        logger('verbose', 'Ścieżka jest katalogiem, odczytywanie plików', 'copyToArchive');
        const files = await fs.promises.readdir(path_to_copy);
        logger('verbose', `Znaleziono ${files.length} plików w katalogu`, 'copyToArchive');
        for (const file of files) {
            const filePath = `${path_to_copy}/${file}`;
            logger('verbose', `Przetwarzanie pliku: ${file}`, 'copyToArchive');
            if ((await fs.promises.stat(filePath)).isFile()) {
                const destPath = `${archdir}/${file}`;
                logger('verbose', `Sprawdzanie czy ${file} już istnieje w archiwum`, 'copyToArchive');
                if (fs.existsSync(destPath)) {
                    logger('log', `Plik ${file} istnieje w archiwum.`, 'copyToArchive');
                    continue;
                }
                logger('verbose', `Kopiowanie ${file} do archiwum`, 'copyToArchive');
                await fs.promises.copyFile(filePath, destPath);
                logger('log', `Skopiowano plik ${file} do archiwum.`, 'copyToArchive');
            } else {
                logger('warn', `Nie można skopiować ${file}, ponieważ nie jest to plik.`, 'copyToArchive');
            }
        }
        return { ok: true };
    } catch (err) {
        logger('error', `Błąd podczas kopiowania do archiwum (${path_to_copy}): ${err.message}`, 'copyToArchive');
        if (global.debugmode === true) {
            DebugSaveToFile('ArchiveModule', 'copyToArchive', 'catched_error', err);
            logger('verbose', `Stacktrace został zrzucony do /debug`, 'copyToArchive');
        }
        return { ok: false, error: err.message };
    }
}

function copyFromArchive(file, destPath) {
    const srcPath = `${archdir}/${file}`;
    logger('verbose', `Sprawdzanie czy plik istnieje w archiwum: ${srcPath}`, 'copyFromArchive');
    if (!fs.existsSync(srcPath)) return logger('error', `Plik ${file} nie istnieje w archiwum.`, 'copyFromArchive');
    logger('verbose', `Kopiowanie pliku z ${srcPath} do ${destPath}`, 'copyFromArchive');
    fs.copyFileSync(srcPath, destPath);
    logger('log', `Skopiowano plik ${file} z archiwum do ${destPath}.`, 'copyFromArchive');
    return `Skopiowano/Pobrano plik ${file} z archiwum do ${destPath}.`;
}

function checkIfFileExistsInArchive(file) {
    logger('verbose', `Sprawdzanie czy plik istnieje w archiwum: ${file}`, 'checkIfFileExistsInArchive');
    const filePath = `${archdir}/${file}`;
    logger('verbose', `Pełna ścieżka do sprawdzenia: ${filePath}`, 'checkIfFileExistsInArchive');
    if (fs.existsSync(filePath)) {
        logger('log', `Plik ${file} istnieje w archiwum.`, 'checkIfFileExistsInArchive');
        return true;
    } else {
        logger('log', `Plik ${file} nie istnieje w archiwum.`, 'checkIfFileExistsInArchive');
        return false;
    }
}

async function archiveSongsQuery() {
    const getMetadata = async (filePath) => {
        logger('verbose', `Pobieranie metadanych dla: ${filePath}`, 'archiveSongsQuery');
        try {
            const metadata = await parseFile(filePath);
            const title = metadata.common.title || path.basename(filePath, path.extname(filePath));
            const artist = metadata.common.artist || 'Nieznany Artysta';
            const duration = metadata.format.duration || 0;
            logger('verbose', `Pobrano metadane: ${title} - ${artist}`, 'archiveSongsQuery');
            return { title, artist, duration, filePath, relativePath: getArchiveRelativePath(filePath) };
        } catch (error) {
            logger('error', `Wystąpił błąd podczas próby odczytania metadanych z pliku ${filePath}`, 'archiveSongsQuery');
            if (global.debugmode === true) {
                DebugSaveToFile('ArchiveModule', 'archiveSongsQuery', 'catched_error', error);
                logger('verbose',`Stacktrace został zrzucony do /debug`,'archiveSongsQuery');    
            }
            return { title: path.basename(filePath, path.extname(filePath)), artist: 'Nieznany Artysta', duration: 0, filePath, relativePath: getArchiveRelativePath(filePath)};
        }
    };
    logger('verbose', 'Pobieranie wszystkich plików MP3 z archiwum', 'archiveSongsQuery');
    const allMp3Files = await getAllMp3FilesInArchive();
    logger('verbose', `Znaleziono ${allMp3Files.length} plików MP3`, 'archiveSongsQuery');
    logger('verbose', 'Tworzenie promises dla metadanych wszystkich plików', 'archiveSongsQuery');
    const metadataPromises = allMp3Files.map(filePath => {
        return getMetadata(filePath);
    });
    logger('verbose', 'Oczekiwanie na pobranie wszystkich metadanych', 'archiveSongsQuery');
    return Promise.all(metadataPromises);
}

async function getAllMp3FilesInArchive() {
    const mp3Files = [];
    async function scanDirectory(dir) {
        logger('verbose', `Skanowanie katalogu: ${dir}`, 'getAllMp3FilesInArchive');
        try {
            const items = await fs.promises.readdir(dir);
            logger('verbose', `Znaleziono ${items.length} elementów w katalogu`, 'getAllMp3FilesInArchive');
            for (const item of items) {
                const fullPath = `${dir}/${item}`;
                const stat = await fs.promises.stat(fullPath);
                if (stat.isDirectory()) {
                    logger('verbose', `${item} jest katalogiem, skanowanie rekurencyjne`, 'getAllMp3FilesInArchive');
                    await scanDirectory(fullPath);
                } else if (stat.isFile() && item.endsWith('.mp3')) {
                    logger('verbose', `Znaleziono plik MP3: ${item}`, 'getAllMp3FilesInArchive');
                    mp3Files.push(fullPath);
                }
            }
        } catch (err) {
            logger('error', `Błąd podczas odczytu katalogu ${dir}: ${err.message}`, 'getAllMp3FilesInArchive');
            if (global.debugmode === true) {
                DebugSaveToFile('ArchiveModule', 'getAllMp3FilesInArchive', 'catched_error', err);
                logger('verbose',`Stacktrace został zrzucony do /debug`,'getAllMp3FilesInArchive');    
            }
        }
    }
    await scanDirectory(archdir);
    return mp3Files;
}

async function searchInArchive(query/*, options = {}*/) {
    // const { caseSensitive = false, limit = null } = options;
    // logger('verbose', `Opcje wyszukiwania - caseSensitive: ${caseSensitive}, limit: ${limit}`, 'searchInArchive');
    if (!query || query.trim() === '') {
        logger('verbose', yellow('Puste zapytanie wyszukiwania!'), 'searchInArchive');
        return { metadataMatches: [], filenameMatches: [], all: [] };
    }
    logger('verbose', `Wyszukiwanie w archiwum: "${query}"`, 'searchInArchive');
    const searchQuery = query.toLowerCase();
    //Stworzyłem to aby było ale w sumie po co?
    // if (caseSensitive) {
    //     searchQuery = query;
    // } else {
    //     searchQuery = query.toLowerCase();
    // }
    logger('verbose', `Zapytanie wyszukiwania: "${searchQuery}"`, 'searchInArchive');
    const metadataMatches = [];
    const filenameMatches = [];
    try {
        logger('verbose', 'Sprawdzanie czy katalog archiwum istnieje', 'searchInArchive');
        if (!fs.existsSync(archdir)) {
            logger('warn', 'Katalog archiwum nie istnieje!', 'searchInArchive');
            logger('verbose', yellow('Zwracanie pustych wyników - brak katalogu'), 'searchInArchive');
            return { metadataMatches: [], filenameMatches: [], all: [] };
        }
        logger('verbose', 'Pobieranie listy wszystkich plików MP3', 'searchInArchive');
        const files = await getAllMp3FilesInArchive();
        const BATCH_SIZE = 20;
        logger('verbose', `Rozpoczęcie przeszukiwania ${files.length} plików`, 'searchInArchive');
        for (let i = 0; i < files.length; i += BATCH_SIZE) {
            const batch = files.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(batch.map(async (filePath) => {
                try {
                    logger('verbose', `Parsowanie metadanych pliku`, 'searchInArchive');
                    const metadata = await parseFile(filePath);
                    const title = metadata.common.title || '';
                    const artist = metadata.common.artist || '';
                    const album = metadata.common.album || '';
                    logger('verbose', `Metadane: ${title} - ${artist} (${album})`, 'searchInArchive');
                    const metadataText = `${title} ${artist} ${album}`.toLowerCase();
                    // if (caseSensitive) {
                    //     metadataText = `${title} ${artist} ${album}`;
                    // } else {
                    //     metadataText = `${title} ${artist} ${album}`.toLowerCase();
                    // }
                    const resultObject = {
                        filename: filePath.split('/').pop(),
                        path: filePath,
                        relativePath: getArchiveRelativePath(filePath),
                        title: title || path.basename(filePath, path.extname(filePath)),
                        artist: artist || 'Nieznany Artysta',
                        album: album,
                        duration: metadata.format.duration || 0,
                        format: metadata.format.container || 'mp3',
                    };
                    let matchedByMetadata = false;
                    let matchedByFilename = false;
                    logger('verbose', `Sprawdzanie dopasowania w metadanych`, 'searchInArchive');
                    if (metadataText.trim() && metadataText.includes(searchQuery)) {
                        logger('verbose', `Znaleziono dopasowanie w metadanych!`, 'searchInArchive');
                        matchedByMetadata = true;
                        metadataMatches.push({ ...resultObject, matchType: 'metadata' });
                    }
                    logger('verbose', `Sprawdzanie dopasowania w nazwie pliku`, 'searchInArchive');

                    const filename = filePath.split('/').pop().replace(/\.mp3$/i, '');
                    const filenameText = /*caseSensitive ?*/ filename.toLowerCase() /*: filename.toLowerCase()*/;
                    if (filenameText.includes(searchQuery) && !matchedByMetadata) {
                        logger('verbose', `Znaleziono dopasowanie w nazwie pliku!`, 'searchInArchive');
                        matchedByFilename = true;
                        if (!matchedByMetadata) {
                            filenameMatches.push({ ...resultObject, matchType: 'filename' });
                        }
                    }
                    // if (limit && (metadataMatches.length + filenameMatches.length) >= limit) {
                    //     logger('verbose', `Osiągnięto limit wyników: ${limit}`, 'searchInArchive');
                    //     break;
                    // }
                } catch (err) {
                    logger('error', `Nie można odczytać metadanych pliku ${filePath}: ${err.message}`, 'searchInArchive');
                    if (global.debugmode === true) {
                        DebugSaveToFile('ArchiveModule', 'searchInArchive', 'catched_error', err);
                        logger('verbose',`Stacktrace został zrzucony do /debug`,'searchInArchive');    
                    }
                    logger('verbose', `Pomijanie pliku ${filePath.split('/').pop()} z powodu błędu`, 'searchInArchive');
                }
            }));
        }
        logger('verbose', `Przeszukiwanie zakończone`, 'searchInArchive');
        const allResults = [...metadataMatches, ...filenameMatches];
        logger('verbose', `Znaleziono ${allResults.length} wyników dla zapytania: "${query}"`, 'searchInArchive');
        logger('verbose', `Zwracanie wyników wyszukiwania`, 'searchInArchive');
        return { metadataMatches, filenameMatches, all: allResults };
    } catch (err) {
        logger('error', `Błąd podczas wyszukiwania w archiwum: ${err.message}`, 'searchInArchive');
        if (global.debugmode === true) {
            DebugSaveToFile('ArchiveModule', 'searchInArchive', 'catched_error', err);
            logger('verbose',`Stacktrace został zrzucony do /debug`,'searchInArchive');    
        }
        logger('verbose', `Zwracanie pustych wyników z powodu błędu`, 'searchInArchive');
        return { metadataMatches: [], filenameMatches: [], all: [] };
    }
}

function deleteFromArchive(filename) {
    const filePath = `${archdir}/${filename}`;
    logger('verbose', `Pełna ścieżka do usunięcia: ${filePath}`, 'deleteFromArchive');
    logger('verbose', `Sprawdzanie czy plik istnieje`, 'deleteFromArchive');
    if (!fs.existsSync(filePath)) {
        logger('error', `Plik ${filename} nie istnieje w archiwum.`, 'deleteFromArchive');
        logger('verbose', `Zwracanie błędu - plik nie istnieje`, 'deleteFromArchive');
        return { error: `Plik ${filename} nie istnieje w archiwum.` };
    }
    try {
        logger('verbose', `Plik istnieje, przystąpienie do usuwania`, 'deleteFromArchive');
        fs.unlinkSync(filePath);
        logger('log', `Usunięto plik ${filename} z archiwum.`, 'deleteFromArchive');
        return { message: `Usunięto plik ${filename} z archiwum.` };
    } catch (err) {
        logger('error', `Błąd podczas usuwania pliku ${filename}: ${err.message}`, 'deleteFromArchive');
        if (global.debugmode === true) {
            DebugSaveToFile('ArchiveModule', 'deleteFromArchive', 'catched_error', err);
            logger('verbose',`Stacktrace został zrzucony do /debug`,'deleteFromArchive');    
        }
        return { error: `Błąd podczas usuwania: ${err.message}` };
    }
}

function getArchiveSubfolders() {
    logger('verbose', 'Pobieranie listy podkatalogów archiwum', 'getArchiveSubfolders');
    if (!fs.existsSync(archdir)) {
        logger('warn', 'Katalog archiwum nie istnieje', 'getArchiveSubfolders');
        return [];
    }
    const items = fs.readdirSync(archdir);
    const subfolders = [];
    for (const item of items) {
        const itemPath = path.join(archdir, item);
        const stat = fs.statSync(itemPath);
        if (stat.isDirectory()) {
            const files = fs.readdirSync(itemPath);
            const mp3Count = files.filter(f => path.extname(f).toLowerCase() === '.mp3').length;
            subfolders.push({
                name: item,
                mp3Count: mp3Count
            });
        }
    }
    logger('verbose', `Znaleziono ${subfolders.length} podkatalogów w archiwum`, 'getArchiveSubfolders');
    return subfolders;
}

async function copyFromArchiveToSix(subfolderName, clearFolder = false) {
    logger('verbose', `Kopiowanie z archiwum/${subfolderName} do playlisty 6`, 'copyFromArchiveToSix');
    const shouldClear = clearFolder === true;
    const sourceDir = path.join(archdir, subfolderName);
    const targetDir = './mp3/6';
    try {
        await fs.promises.access(sourceDir);
    } catch {
        logger('error', `Podkatalog ${subfolderName} nie istnieje w archiwum`, 'copyFromArchiveToSix');
        throw new Error(`Podkatalog ${subfolderName} nie istnieje w archiwum`);
    }
    const files = await fs.promises.readdir(sourceDir);
    const mp3Files = files.filter(file => path.extname(file).toLowerCase() === '.mp3');
    const existingFiles = (await fs.promises.readdir(targetDir)).filter(f => path.extname(f).toLowerCase() === '.mp3');
    const hasExistingFiles = existingFiles.length > 0;
    if (hasExistingFiles && !shouldClear) {
        logger('verbose', `Folder 6 zawiera ${existingFiles.length} plików`, 'copyFromArchiveToSix');
        return {
            needsConfirmation: true,
            existingFilesCount: existingFiles.length
        };
    }
    if (shouldClear && hasExistingFiles) {
        logger('verbose', `Usuwanie ${existingFiles.length} plików z folderu 6`, 'copyFromArchiveToSix');
        for (const file of existingFiles) {
            const filePath = path.join(targetDir, file);
            await fs.promises.unlink(filePath);
        }
        logger('log', `Wyczyszczono folder playlisty 6 (${existingFiles.length} plików)`, 'copyFromArchiveToSix');
    }
    logger('verbose', `Kopiowanie ${mp3Files.length} plików MP3`, 'copyFromArchiveToSix');
    let copiedCount = 0;
    let errors = [];
    for (const file of mp3Files) {
        try {
            const sourcePath = path.join(sourceDir, file);
            const targetPath = path.join(targetDir, file);
            await fs.promises.copyFile(sourcePath, targetPath);
            copiedCount++;
        } catch (err) {
            logger('error', `Błąd podczas kopiowania ${file}: ${err.message}`, 'copyFromArchiveToSix');
            errors.push({ file, error: err.message });
        }
    }
    logger('log', `Skopiowano z archiwum do playlisty 6: ${copiedCount}/${mp3Files.length} plików`, 'copyFromArchiveToSix');
    return {
        needsConfirmation: false,
        totalFiles: mp3Files.length,
        copiedFiles: copiedCount,
        errors: errors
    };
}

async function movePlaylistToArchive(playlistId, userNotice = null) {
    logger('verbose', `Przenoszenie playlisty ${playlistId} do archiwum`, 'movePlaylistToArchive');
    const sourceDir = `./mp3/${playlistId}`;
    if (!fs.existsSync(sourceDir)) {
        logger('error', `Folder playlisty ${playlistId} nie istnieje`, 'movePlaylistToArchive');
        throw new Error(`Folder playlisty ${playlistId} nie istnieje`);
    }
    let playlistName = getPlaylistName(playlistId);
    const files = await fs.promises.readdir(sourceDir);
    const mp3Files = files.filter(file => path.extname(file).toLowerCase() === '.mp3');
    if (mp3Files.length === 0) {
        logger('warn', `Playlista ${playlistId} jest pusta, brak plików do przeniesienia`, 'movePlaylistToArchive');
        return `Playlista ${playlistId} jest pusta, brak plików do przeniesienia`;
    }
    // YYYY-MM-DD-HH-MM-NR-NAZWA
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const dateTimeStr = `${year}-${month}-${day}-${hours}-${minutes}`;
    //const folderName = `${dateTimeStr}-${playlistId}-${playlistName}`;
    let folderName;
    if (userNotice) {
        folderName = `${playlistId}-${playlistName}-${userNotice}`;
    } else {
        folderName = `${playlistId}-${playlistName}-${dateTimeStr}`;
    }
    const secuCheck = pathSecurityChecker(folderName, archdir);
    if (secuCheck.includes('_ATTEMPT')) {
        logger('error', `Próba zapisu poza katalog archiwum (${secuCheck}): ${folderName}`, 'movePlaylistToArchive');
        throw new Error('Niebezpieczna ścieżka folderu archiwum!');
    }
    const targetDir = path.join(archdir, folderName);
    logger('verbose', `Tworzenie folderu: ${targetDir}`, 'movePlaylistToArchive');
    await fs.promises.mkdir(targetDir, { recursive: true });
    logger('verbose', `Przenoszenie ${mp3Files.length} plików MP3`, 'movePlaylistToArchive');
    let copiedCount = 0;
    let errors = [];
    for (const file of mp3Files) {
        try {
            const sourcePath = path.join(sourceDir, file);
            const targetPath = path.join(targetDir, file);
            //fs.renameSync(sourcePath, targetPath);
            await fs.promises.copyFile(sourcePath, targetPath);
            await fs.promises.unlink(sourcePath);
            copiedCount++;
        } catch (err) {
            logger('error', `Błąd podczas przenoszenia ${file}: ${err.message}`, 'movePlaylistToArchive');
            errors.push({ file, error: err.message });
        }
    }
    logger('log', `Przeniesiono playlistę ${playlistId} do archiwum: ${copiedCount}/${mp3Files.length} plików`, 'movePlaylistToArchive');
    return {
        folderName: folderName,
        totalFiles: mp3Files.length,
        copiedFiles: copiedCount,
        errors: errors
    };
}

function copyFileFromArchiveToPlaylist(file, playlistId) {
    logger('verbose', `Kopiowanie pliku ${file} do playlisty ${playlistId}`, 'copyFileToPlaylist');

    const playlistPath = playlistId.toString().replace(/^\/+|\/+$/g, '');
    const targetDir = path.join('./mp3', playlistPath);
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

    const basename = path.basename(file);
    const destPath = path.join(targetDir, basename);

    if (fs.existsSync(destPath)) {
        logger('warn', `Plik ${basename} już istnieje w ${targetDir}`, 'copyFileToPlaylist');
        return `Plik już istnieje: ${basename}`;
    }

    return copyFromArchive(file, destPath);
}

export { initArchive, copyToArchive, copyFromArchive, copyFileFromArchiveToPlaylist, checkIfFileExistsInArchive, searchInArchive, getAllMp3FilesInArchive, archiveSongsQuery, deleteFromArchive, getArchiveSubfolders, copyFromArchiveToSix, movePlaylistToArchive, archdir };