import { expect, it } from 'vitest';
import { renderHtmlThumbnail } from './render-html-thumbnail';

function image(source: string) {
  const url = renderHtmlThumbnail(source);
  if (!url) throw new Error('Expected a static image');
  return decodeURIComponent(url.slice(url.indexOf(',') + 1));
}

it('preserves text, simple inline styles and a stable viewport for a landing page', () => {
  const svg = image('<style>/* main */ .hero { background:linear-gradient(#091630, #224466); min-height:100vh; }'
    + 'h1 { font-size:10vw }</style><main class="hero"><h1 style="color: white">A &amp; B</h1></main>');
  expect(svg).toContain('.hero{background:linear-gradient(#091630, #224466);min-height:960px}');
  expect(svg).toContain('h1{font-size:72px}');
  expect(svg).toContain('<main class="hero"><h1 style="color:white">A &amp; B</h1></main>');
});

it('does not copy executable elements, event handlers, resource references, or arbitrary CSS', () => {
  const svg = image('<meta http-equiv="refresh" content="0;url=probe"><link rel="stylesheet" href="probe">'
    + '<style>@import "probe"; body{background:url(probe)} .hero{color:blue;background:image-set(url(probe))}'
    + 'p {background:u\\72l(probe);animation:probe} @font-face{src:url(probe)}</style>'
    + '<body onload="probe()"><script>probe()</script><iframe src="probe"></iframe><svg><image href="probe"/></svg>'
    + '<img src="probe" onerror="probe()"><object data="probe"></object><a href="probe" onclick="probe()">See</a>'
    + '<p hidden>probe</p><p style="background:url(probe);color:#abc">&lt;img src=x&gt;</p></body>');
  expect(svg).not.toMatch(/probe|<script|<img|<iframe|<object|href=|onload=|onclick=|url\(/i);
  expect(svg).toContain('.hero{color:blue}');
  expect(svg).toContain('<a>See</a><p style="color:#abc">&lt;img src=x&gt;</p>');
});

it('uses only the title for a script shell and falls back to paper if there is nothing to show', () => {
  const shell = '<div id="app"></div><script>document.write("dynamic")</script>';
  expect(renderHtmlThumbnail(shell)).toBeNull();
  const svg = image('<title>Demo &amp; Co</title>' + shell);
  expect(svg).toContain('<h1>Demo &amp; Co</h1>');
  expect(svg).not.toContain('dynamic');
  expect(image('Visible' + '<div>'.repeat(400) + 'Too deep')).not.toContain('Too deep');
  expect(image('🙂'.repeat(4100) + 'Too long')).not.toContain('Too long');
});
