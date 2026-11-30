// Words never used as contrast words (FT.contrast), by class: names and
// other words written with a capital (the word list keeps those that
// dictionaries also know in lowercase, tools/make_wordlist.py), abbreviations
// and clipped or informal forms, and sensitive words. Words with an
// apostrophe are left out by rule (FT.contrast).
// Design choice: reviewed by hand over the minimal pairs of every letter
// pair among the 3,000 most common words of data/en.words.js, and the names
// among those words (test/contrast.test.js sweeps every letter pair).
// Regenerate the review when the word list changes.
(function (g) {
  var FT = g.FT = g.FT || {}; FT.data = FT.data || {};
  FT.data.contrastExclusions = FT.data.contrastExclusions || {};
  FT.data.contrastExclusions.en = {
    names: ['africa', 'angeles', 'asia', 'august', 'ben', 'bob', 'boston', 'brazil', 'bush', 'canada', 'chicago', 'china', 'colorado', 'dan', 'davis', 'don',
      'england', 'eric', 'europe', 'facebook', 'ford', 'france', 'german', 'germany', 'google', 'harry', 'henry', 'hong', 'i', 'ireland', 'italy',
      'jack', 'japan', 'joe', 'johnson', 'jordan', 'june', 'kim', 'kong', 'lee', 'lewis', 'martin', 'mary', 'mexico', 'michigan', 'mike',
      'miller', 'nick', 'obama', 'pacific', 'peter', 'russia', 'ryan', 'sam', 'san', 'scotland', 'smith', 'soviet', 'spain', 'sydney', 'tom',
      'tony', 'toronto', 'trump', 'twitter', 'wales', 'williams', 'york', 'youtube', 'zealand'],
    abbreviations: ['anti', 'auto', 'dont', 'gonna', 'gotta', 'haha', 'http', 'info', 'kinda', 'mid', 'multi', 'non', 'ok', 'per', 'pro', 'semi',
      'sub', 'tech', 'thats', 'wanna'],
    sensitive: ['ass', 'bullshit', 'damn', 'gay', 'god', 'hell', 'jews', 'sex', 'sexual', 'suicide'],
  };
})(typeof window !== 'undefined' ? window : globalThis);
