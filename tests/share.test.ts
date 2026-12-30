import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractDouyinVideoId,
  extractShareUrl,
  isDirectMediaUrl,
  isDouyinShareUrl,
  linkPreview,
} from "../shared/links.ts";
import { findDouyinItem, parseDouyinRouterData } from "../server/douyin.ts";

test("extractShareUrl handles whole Douyin share text, direct URLs and trailing punctuation", () => {
  const share =
    "1.53 U@L.WZ Pkc:/ :4pm 05/21 Claude Code 零基础终极教程！ 这期视频带你系统搞定 Claude Code： https://v.douyin.com/AbCdEf12345/ 复制此链接，打开Dou音搜索，直接观看视频！";
  assert.equal(extractShareUrl(share), "https://v.douyin.com/AbCdEf12345/");
  assert.equal(extractShareUrl("看这个 https://example.com/video.mp4?x=1。"), "https://example.com/video.mp4?x=1");
  assert.equal(extractShareUrl("(https://v.douyin.com/AbCdEf12345/)"), "https://v.douyin.com/AbCdEf12345/");
  assert.equal(extractShareUrl("v.douyin.com/AbCdEf12345/"), "https://v.douyin.com/AbCdEf12345/");
  assert.equal(extractShareUrl("没有链接的一段话"), null);
  assert.equal(extractShareUrl(""), null);
  assert.equal(extractShareUrl("   \n\t "), null);
});

test("URL classification helpers", () => {
  assert.equal(isDirectMediaUrl("https://cdn.example.com/a/b.MP4?token=1"), true);
  assert.equal(isDirectMediaUrl("https://www.douyin.com/video/123"), false);
  assert.equal(isDirectMediaUrl("https://example.com/video.mp4x"), false);
  assert.equal(isDouyinShareUrl("https://v.douyin.com/AbCdEf12345/"), true);
  assert.equal(isDouyinShareUrl("https://www.iesdouyin.com/share/video/7636872072064470298/"), true);
  assert.equal(isDouyinShareUrl("https://www.douyin.com/video/7636872072064470298"), true);
  assert.equal(isDouyinShareUrl("https://evil-douyin.com.example/video/1"), false);
  assert.equal(extractDouyinVideoId("https://www.iesdouyin.com/share/video/7636872072064470298/?region=CN"), "7636872072064470298");
  assert.equal(extractDouyinVideoId("https://www.douyin.com/discover?modal_id=7636872072064470298"), "7636872072064470298");
  assert.equal(extractDouyinVideoId("https://www.douyin.com/user/abc"), null);
  assert.equal(linkPreview("https://v.douyin.com/AbCdEf12345/"), "v.douyin.com/AbCdEf12345");
});

test("parseDouyinRouterData + findDouyinItem read the embedded share-page payload", () => {
  const payload = {
    loaderData: {
      video_layout: null,
      "video_(id)/page": {
        videoInfoRes: {
          item_list: [
            {
              aweme_id: "7636872072064470298",
              desc: "Claude Code 零基础终极教程！\n第二行简介",
              author: { nickname: "测试作者" },
              video: {
                duration: 3179534,
                play_addr: { url_list: ["https://aweme.snssdk.com/aweme/v1/playwm/?video_id=demo&ratio=720p"] },
              },
            },
          ],
        },
      },
    },
    errors: {},
  };
  const html = `<!doctype html><html><body><div>prelude</div><script>window._ROUTER_DATA = ${JSON.stringify(payload)}</script></body></html>`;
  const parsed = parseDouyinRouterData(html);
  assert.ok(parsed);
  const item = findDouyinItem(parsed);
  assert.ok(item);
  assert.equal(item.aweme_id, "7636872072064470298");
  assert.equal(item.video.play_addr.url_list[0], "https://aweme.snssdk.com/aweme/v1/playwm/?video_id=demo&ratio=720p");
  assert.equal(findDouyinItem({ loaderData: {} }), null);
  assert.equal(parseDouyinRouterData("<html>no data</html>"), null);
  assert.equal(parseDouyinRouterData("_ROUTER_DATA = {broken json"), null);
});

test("parseDouyinRouterData tolerates braces and escaped quotes inside strings", () => {
  const payload = { loaderData: { page: { videoInfoRes: { item_list: [{ desc: 'a } "quoted" { b', video: { play_addr: { url_list: ["https://example.com/v.mp4"] } } }] } } } };
  const html = `window._ROUTER_DATA = ${JSON.stringify(payload)};window.END = 1;`;
  const item = findDouyinItem(parseDouyinRouterData(html));
  assert.equal(item.desc, 'a } "quoted" { b');
});
