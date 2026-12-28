/** The video id in a YouTube link (watch, youtu.be, shorts, live, embed), or null. */
export const youtubeIdOf = (url) => String(url || '').match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([A-Za-z0-9_-]{11})/)?.[1] || null;
