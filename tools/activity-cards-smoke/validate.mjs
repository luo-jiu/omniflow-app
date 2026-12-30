import assert from 'node:assert/strict';

const palette = ['#d65654', '#4f81ce', '#2d9d78'];

function verifyAlbum(album, video = false) {
  assert.equal(album.video, video);
  assert.equal(album.image, !video);
  assert.ok(album.captionBelow && album.heading && album.badge.fits);
  assert.equal(album.text, '');
  assert.equal(album.hasMetadata, false);
  assert.equal(album.tooltip, album.heading + ' · ' + album.description);
}

function verifyGalleryGrid({ childQueries, tiles }, language) {
  assert.equal(childQueries, 0);
  assert.equal(tiles.length, 21);
  for (const [index, tile] of tiles.entries()) {
    const video = index === 7;
    assert.equal(tile.id, 9300 + index);
    assert.ok(tile.visible, 'Hidden thumbnail: ' + tile.id);
    assert.equal(tile.text, '');
    assert.equal(tile.hasMetadata, false);
    assert.equal(tile.hasDots, index % 3 === 2);
    assert.equal(tile.title, '海岸与潮汐 ' + (index + 1) + (video ? '.mp4' : '.png'));
    assert.equal(tile.label, tile.title);
    assert.equal(tile.description, video ? language === 'en-US' ? 'Video' : '视频' : null);
    assert.equal(tile.video, video);
    assert.equal(tile.image, !video);
  }
}

// Physical geometry comes from the running renderer. Do not compare translated
// title attributes: they can pass even when the text on screen is clipped.
function verifyLayout(key, { rows, zoom, header, positionCentered }) {
  const viewer = key.split('-')[0];
  assert.equal(rows.length, key === 'comic-mixed' || viewer === 'video' ? 8 : viewer === 'comic' ? 7 : 6, key);
  if (key === 'comic-mixed') {
    assert.equal(rows[0].width, 248);
    assert.equal(rows[7].status, 'completed');
    assert.equal(rows[7].type.text, '合集');
  }
  if (key.includes('minimum')) assert.equal(zoom, '0.72', key);
  if (key.endsWith('-list') || key.endsWith('-list-en')) {
    assert.equal(header, key.endsWith('-en') ? 'Progress' : '进度', key);
    if (!key.startsWith('chapters')) assert.ok(positionCentered, key);
  }
  for (const row of rows) {
    const where = key + '/' + row.id;
    assert.ok(row.visible && row.title, 'Hidden card: ' + where);
    assert.deepEqual(row.colors, palette.slice(0, row.id % 5 || 3), where);
    for (const text of [row.position, row.facts, row.type]) {
      assert.ok(text.fits, 'Clipped ' + where + ': ' + text.text);
    }
    if (viewer === 'gallery') verifyAlbum(row.album, row.id === 38004);
    else if (row.id !== 18006) assert.ok(row.facts.text, 'No work facts: ' + where);
    if (viewer === 'audio' || viewer === 'video') {
      assert.doesNotMatch([row.activity.text, row.detail.text, row.activityTitle].join(' '),
        /试听|试看|Sampled|Previewed|Watched \d+s|00:09/i, where);
      if (viewer === 'video' && !/compact|minimum|list/.test(key) && ['used', 'resume'].includes(row.status)) {
        assert.ok(row.roundedPlay, where);
      }
    }
    if (key.includes('list-narrow') && row.position.text) assert.ok(row.below, where);
  }
  const [first, second, third, fourth, fifth, sixth] = rows;
  if (viewer === 'chapters') {
    assert.match(fourth.type.text, /第 4 话|Chapter 4/);
    assert.match(fourth.position.text, /第 7 页|Page 7/);
    for (const chapter of rows) {
      assert.match(chapter.type.text, /第 \d+ 话|Chapter \d+/);
      assert.match(chapter.facts.text, /32 页|32 pages/);
    }
  } else if (viewer === 'comic') {
    for (const book of [first, third, fourth]) {
      assert.equal(book.hasTypeLabel, false, 'Unexpected book label or spacer: ' + key);
      assert.match(book.facts.text, /32 页|32 pages/);
    }
    for (const collection of [second, fifth, sixth, rows[6]]) assert.match(collection.type.text, /^(合集|Collection)$/);
    assert.match(first.position.text, /第 23 页|Page 23/);
    const grid = !/compact|minimum|list/.test(key);
    if (grid) {
      assert.ok(rows.every(row => row.titleInset === first.titleInset), 'Uneven titles: ' + key);
      assert.match(second.position.text, /第 4 话 · 第 7 \/ 32 页|Chapter 4 · Page 7 of 32/);
      assert.match(fifth.position.text, /第 123 话 · 第 456 \/ 560 页|Chapter 123 · Page 456 of 560/);
      assert.match(rows[6].position.text, /第 456 \/ 560 页|Page 456 of 560/);
    } else {
      assert.match(second.position.text, /第 4 话 · 第 7 页|Chapter 4 · Page 7/);
      assert.match(fifth.position.text, /第 123 话 · 第 456 页|Chapter 123 · Page 456/);
      assert.match(rows[6].position.text, /第 456 页|Page 456/);
    }
    assert.equal(rows[6].source, '第二季 / 海岸');
    assert.match(second.facts.text, /100 话|100 chapters/);
    assert.match(sixth.facts.text, /100 话|100 chapters/);
  } else if (viewer === 'gallery') {
    assert.match(first.album.description, /第 18 张|Image 18/);
    assert.match(second.album.description, /第 8 项 · 01:23|Item 8 · 01:23/);
    assert.match(second.album.description, /20 图片 · 1 视频|20 images · 1 video/);
    assert.match(third.album.description, /^夏日旅行.*(第 18 张|Image 18)/);
    for (const { album } of [third, sixth]) {
      assert.match(album.description, /19 个相册|19 albums/);
      assert.match(album.badge.text, /^(归档|Archive)$/);
    }
    for (const { album } of [first, second, fourth, fifth]) assert.equal(album.badge.text, '');
    assert.match(fourth.album.description, /^(20 图片 · 1 视频|20 images · 1 video)$/);
    return;
  } else if (viewer === 'video') {
    assert.match(first.position.text, /18:42/);
    assert.match(second.position.text, /4 .*08:12/);
    assert.equal(fourth.facts.text, '36:40');
    assert.match(sixth.facts.text, /9 集|9 episodes/);
    assert.equal(rows[6].status, 'resume');
    assert.match(rows[6].position.text, /01:23$/);
    assert.equal(rows[7].status, 'used');
    assert.match(rows[7].position.text, /^(看过|Watched)$/);
  } else {
    assert.match(first.position.text, /3 .*12:36/);
    assert.equal(second.status, 'resume');
    assert.match(second.position.text, /^(第 2 轨|Track 2) · 01:23$/);
    assert.equal(sixth.status, 'used');
    assert.match(sixth.position.text, /^(听过|Listened)$/);
    assert.match(fourth.facts.text, /6 轨 · 54 分钟|6 tracks · 54 minutes/);
    assert.doesNotMatch(third.detail.text, /播放|plays/);
    assert.match(third.facts.text, /2\/2/);
  }
  if (viewer === 'video' || viewer === 'audio') assert.match(fifth.position.text, /123 .*12:34:56/);
  if (viewer !== 'chapters') {
    assert.equal(third.status, 'completed');
    assert.ok(third.position.text);
  }
  const unused = viewer === 'chapters' ? first : fourth;
  assert.equal(unused.status, 'none');
  assert.equal(unused.activity.text, '', key);
}

export function validate(report) {
  const { layouts, galleryPaging, selection, collection, chapter, resumeChapter, clears, clearedChapter } = report;
  for (const { revision, first, scroll } of report.samples) {
    assert.equal(first.requests.details, 1);
    assert.equal(first.requests.pages, 1);
    assert.equal(scroll.frames, 150);
    if (revision !== 'after') continue;
    assert.deepEqual(first.requests.batches, [24]);
    assert.equal(first.visible, 12);
    assert.equal(first.titles.length, 1);
    assert.ok(first.containsLabels && first.positionBelow && first.tinted);
    assert.equal(first.facts[11], null);
  }
  for (const [key, layout] of Object.entries(layouts)) verifyLayout(key, layout);
  verifyGalleryGrid(report.galleryGrids['gallery-grid'], 'zh-CN');
  verifyGalleryGrid(report.galleryGrids['gallery-grid-en'], 'en-US');
  assert.ok(galleryPaging.pageRequests.some(([offset, limit]) => offset === 24 && limit === 24));
  assert.ok(galleryPaging.count >= 48 && galleryPaging.count === galleryPaging.unique);
  assert.equal(selection.nodeId, 8000);
  assert.equal(report.newCollection.fileType, 'comic_archive');
  assert.equal(report.newCollection.nodeId, 18005);
  assert.equal(report.defaultChapter.fileType, 'comic');
  assert.equal(report.defaultChapter.nodeId, 48003);
  assert.equal(report.defaultChapter.returnTarget.nodeId, 18001);
  assert.equal(report.defaultChapter.returnTarget.returnTarget.nodeId, 1700);
  assert.equal(collection.fileType, 'comic_archive');
  assert.equal(collection.nodeId, 18001);
  assert.equal(report.afterClear.fileType, 'comic_archive');
  assert.equal(report.afterClear.nodeId, collection.nodeId);
  assert.equal(chapter.fileType, 'comic');
  assert.equal(chapter.nodeId, 48003);
  assert.equal(chapter.returnTarget.nodeId, collection.nodeId);
  assert.equal(chapter.returnTarget.returnTarget.nodeId, 1700);
  assert.equal(resumeChapter.nodeId, chapter.nodeId);
  assert.equal(report.nestedChapter.nodeId, 81006);
  assert.deepEqual(clears.at(-1).controls, [18001, 18000, 58000, 38000, 8000]);
  for (const { feedback } of clears) assert.deepEqual(feedback, ['已清除使用记录']);
  for (const { row } of [...clears, { row: clearedChapter }]) {
    assert.ok(row.visible);
    assert.equal(row.activity.text, '');
    if (row.id === 38000) {
      verifyAlbum(row.album);
      assert.equal(row.album.description, '24 图片 · 0 视频');
    } else {
      assert.equal(row.status, 'none');
      assert.ok(row.facts.text && row.facts.fits);
    }
    assert.deepEqual(row.colors, palette.slice(0, row.id % 5 || 3));
  }
}
