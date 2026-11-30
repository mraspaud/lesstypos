'use strict';
// Typing with slips, as [target, typed] word pairs, shared by the tests of
// slip pairs (FT.subs) and of the trainer.

// The same word typed n times the same way.
const typedTimes = (n, target, typed) => Array.from({ length: n }, () => [target, typed]);

// One slip of each of 12 pairs, each typed key a different one, among 40
// correct typings of each word: slips that are each no more than chance.
const slippedOnce = [['sun', 'sum'], ['top', 'tip'], ['wed', 'wad'], ['fig', 'fog'], ['lid', 'lad'], ['hut', 'hit'], ['cab', 'cob'], ['jam', 'jar'], ['kit', 'kip'], ['van', 'ban'], ['yes', 'yet'], ['row', 'raw']];
const background = () => slippedOnce.concat(typedTimes(40, slippedOnce.map(([w]) => w).join(' '), slippedOnce.map(([w]) => w).join(' ')));

// e typed as i, and o as u, 10 times in 100, over the background.
const recurringSlips = () => typedTimes(10, 'eat', 'iat').concat(typedTimes(90, 'eat', 'eat'), typedTimes(10, 'dog', 'dug'), typedTimes(90, 'dog', 'dog'), background());

module.exports = { typedTimes, background, recurringSlips };
