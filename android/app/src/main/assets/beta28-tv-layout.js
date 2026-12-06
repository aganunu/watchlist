/* TV shell only: keep the Beta 27 playback/URL patch unchanged. */
(function () {
  'use strict';
  if (!window.__watchlist27Installed) return 'unsupported web build (Beta 27 contract unavailable)';
  if (document.documentElement.dataset.watchlistNativeTv !== 'true') return 'installed';
  if (window.__watchlist28Installed) return 'already installed';
  const rail=document.querySelector('.desktop-side'), header=document.querySelector('.top'), tools=document.querySelector('.top-tools');
  if (!rail || !header || !tools || typeof tvDirectionalCandidate!=='function' || typeof tvCarouselNeighbor!=='function' || typeof isTvEditable!=='function') return 'unsupported TV layout';
  const root=document.documentElement;
  root.classList.add('wl28-tv');
  const versionLabel=document.querySelector('.top .brand .title');
  const build=document.querySelector('meta[name="watchlist-build"]')?.content;
  const version=build?.match(/^beta([0-9]{2,3})-/)?.[1];
  if(versionLabel)versionLabel.textContent=(version?'Watchlist '+version:'Watchlist')+' · STAGING';
  const style=document.createElement('style'); style.id='watchlist28-style';
  style.textContent=`
  html.wl28-tv{--wl28-rail:clamp(120px,13vw,190px);--wl28-head:58px;scroll-padding-top:calc(var(--wl28-head) + 10px);scroll-padding-bottom:16px;scroll-behavior:auto!important}
  .wl28-tv body:not(.player-active){padding-left:var(--wl28-rail)!important;overflow-x:hidden}
  .wl28-tv body:not(.player-active)>.desktop-side{display:flex!important;position:fixed;inset:0 auto 0 0;transform:none;width:var(--wl28-rail);height:100%;margin:0;padding:12px 8px;flex-direction:column;justify-content:center;gap:8px;z-index:35;border-radius:0;border:0;border-right:1px solid var(--line);background:var(--panel);box-shadow:none;overflow-y:auto}
  .wl28-tv body:not(.player-active)>.nav{display:none!important}
  .wl28-tv .desktop-side button{width:100%;height:auto;min-height:44px;flex:0 0 auto;display:flex;align-items:center;justify-content:flex-start;gap:7px;padding:8px 7px;text-align:left;font-size:19px;border:1px solid transparent;border-radius:9px;white-space:normal}
  .wl28-tv .wl28-nav-label{font-size:clamp(13px,1.25vw,18px);font-weight:650;line-height:1.15;overflow-wrap:anywhere}
  .wl28-tv .desktop-side button.active{border-color:var(--gold);background:rgba(223,165,47,.12)}
  .wl28-tv #view-list .row:has(>.detail-poster:focus-visible){outline:3px solid var(--gold2);outline-offset:2px}
  .wl28-tv #view-list .row>.detail-poster:focus-visible{outline:none!important;box-shadow:none!important}
  .wl28-tv body:not(.player-active) .app{max-width:1600px;min-width:0;padding:calc(var(--wl28-head) + 14px) clamp(12px,2vw,28px) 24px!important}
  .wl28-tv body:not(.player-active) .top{position:fixed;top:0;left:var(--wl28-rail);right:0;height:var(--wl28-head);margin:0;padding:5px clamp(12px,2vw,28px);background:var(--bg);border-bottom:1px solid var(--line);z-index:34;gap:8px}
  .wl28-tv .top .brand{font-size:clamp(14px,2vw,22px);min-width:0;overflow:hidden}
  .wl28-tv .top-tools{gap:6px}.wl28-tv .top-tools button{min-width:42px;min-height:42px}
  .wl28-tv body:not(.player-active) .view [data-tv-focusable]{scroll-margin:12px}
  .wl28-tv body:not(.player-active) .view{min-width:0}
  .wl28-tv .hero h1{font-size:clamp(24px,3.8vw,42px)}
  .wl28-tv .hero{align-items:center}.wl28-tv .random{white-space:normal}
  .wl28-tv .view button,.wl28-tv .view a,.wl28-tv #modal button,.wl28-tv #modal input,.wl28-tv #modal select{scroll-margin:10px}
  .wl28-tv body:not(.player-active) button:focus,.wl28-tv body:not(.player-active) a:focus,.wl28-tv body:not(.player-active) input:focus,.wl28-tv body:not(.player-active) select:focus,.wl28-tv body:not(.player-active) textarea:focus,.wl28-tv body:not(.player-active) summary:focus,.wl28-tv body:not(.player-active) [tabindex]:focus,.wl28-tv #modal button:focus,.wl28-tv #modal input:focus,.wl28-tv #modal select:focus{outline:3px solid #ffdb66!important;outline-offset:-3px!important;box-shadow:none!important}
  .wl28-tv .desktop-side button:focus,.wl28-tv .top-tools button:focus{background:#363326;color:#fff}
  .wl28-tv #modalBg:not(.rc6-editing){align-items:center!important;padding:12px!important}
  .wl28-tv #modalBg:not(.rc6-editing) #modal{width:min(920px,94vw);max-height:calc(100vh - 24px)!important;min-height:0;padding:clamp(12px,2vw,22px);border-radius:16px;scroll-padding-block:10px}
  .wl28-tv #modalBg.rc6-editing #modal{width:min(920px,94vw);max-height:calc(var(--rc6-height,100vh) - 16px)!important;min-height:0;padding:10px}
  .wl28-tv #modal .tvx-scroll-tools{position:static!important;z-index:auto;margin-bottom:8px}
  .wl28-tv #modal .b18-source-tabs{flex-wrap:wrap;overflow:visible}
  .wl28-tv #modal fieldset{min-width:0;max-width:100%}.wl28-tv #modal input,.wl28-tv #modal select{max-width:100%}
  .wl28-tv .rc5-keyboard{max-height:calc(100vh - 16px);overflow-y:auto;scroll-padding:8px}
  .wl28-tv .rc5-keyrow button:focus{outline:3px solid #ffdb66!important;outline-offset:-3px}
  .wl28-tv.tvx-frozen .top{pointer-events:none}
  @media(max-height:400px){.wl28-tv{--wl28-head:48px!important}.wl28-tv body:not(.player-active)>.desktop-side{justify-content:flex-start;gap:4px;padding:6px}.wl28-tv .desktop-side button{min-height:38px;padding:5px}.wl28-tv .top-tools button{min-height:36px}}
  `;
  style.textContent+=`
/* Native TV only. Keep desktop/mobile density and existing keyboard/modal contracts intact. */
html[data-watchlist-native-tv="true"] #detailTrustedCast{display:none!important}
html[data-watchlist-native-tv="true"].wl28-tv{--wl28-head:48px}
.wl28-tv #modalBg:not(.rc6-editing){align-items:flex-start!important;justify-content:center!important;padding:12px!important}
.wl28-tv #modalBg:not(.rc6-editing) #modal{margin:0 auto!important;box-sizing:border-box;max-height:calc(100vh - 24px)!important;width:min(1080px,calc(100vw - 24px))!important;padding:12px!important;scroll-padding-block:12px!important}
.wl28-tv #modal h2{font-size:clamp(19px,2.1vw,26px);margin:8px 0}
.wl28-tv #modal .b18-source-tabs{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:6px 0}
.wl28-tv #modal .b18-source-tabs button{min-height:40px;padding:7px 8px;white-space:normal}
.wl28-tv #modal .playback-source-form{gap:7px}
.wl28-tv #modal .b18-source-pane{padding:9px;margin:5px 0}
.wl28-tv #modal .b24-variant-filters{gap:5px;margin:4px 0}
.wl28-tv #modal .b24-online-results{gap:5px;margin:4px 0}
.wl28-tv #modal .b25-catalog{gap:5px;margin:4px 0}
.wl28-tv #modal .b25-match{padding:7px;gap:4px}
.wl28-tv #modal .b16-muted{font-size:.87em;line-height:1.35;margin:5px 0}
.wl28-tv .detail-page-actions{gap:6px;flex-wrap:wrap}
.wl28-tv .detail-page-actions button,.wl28-tv .detail-page-actions a{min-height:40px;padding:8px 10px;white-space:normal}
.wl28-tv .page-title{font-size:clamp(25px,3vw,36px)}
.wl28-tv .search-wrap{margin:8px 0}
.wl28-tv .tmdb-result{gap:8px;padding:8px;min-width:0}
.wl28-tv .tmdb-result-overview{-webkit-line-clamp:2}
.wl28-tv .tmdb-result-actions button{white-space:normal;min-height:38px}
.wl28-tv .b16-history{margin:5px 0}
.b80-catalog-actions{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.b80-catalog-actions button{white-space:normal;max-width:100%}
#b80SourceHint{margin:8px 0;overflow-wrap:anywhere}

`;
  style.textContent+=`
/* Beta100: TV layout only; existing phone/desktop layout is unchanged. */
html.wl28-tv{--wl28-rail:clamp(104px,11vw,160px);--wl28-head:44px}
.wl28-tv body:not(.player-active) .app{width:100%;max-width:100%;box-sizing:border-box;padding:calc(var(--wl28-head) + 10px) 14px 20px!important}
.wl28-tv body:not(.player-active)>.desktop-side{padding:10px 6px;gap:6px}
.wl28-tv .desktop-side button{font-size:16px;min-height:40px;padding:7px 5px;background:transparent;color:var(--text)}
.wl28-tv .top-tools button{min-width:36px;min-height:36px}
.wl28-tv #view-home.active{display:flex;flex-direction:column;gap:10px}
.wl28-tv #view-home>.hero{order:0;margin:0;padding:4px 0;min-height:0;gap:8px}
.wl28-tv #view-home>.hero h1{font-size:clamp(20px,2.4vw,30px);margin:0 0 2px}
.wl28-tv #view-home>.hero p{font-size:12px;margin:0}
.wl28-tv #view-home>#b16Shelves{order:3;min-width:0}
.wl28-tv #view-home>#b23FocusPreview{order:1}
.wl28-tv #view-home>.search-wrap{order:5;margin:0}
.wl28-tv #view-home>.b16-toolbar{order:4;margin:0}
.wl28-tv #view-home>.quick-actions{order:5;margin:0}
.wl28-tv #view-home>#homeStats{order:6;margin:0}
.wl28-tv #b16Shelves .section{margin-block:0 16px;min-width:0}
.wl28-tv #b16Shelves .section-head{margin:0 0 6px}
.wl28-tv #b16Shelves .section-head h2{font-size:clamp(18px,2vw,24px);margin:0}
.wl28-tv #b16Shelves .carousel-shell{min-width:0;max-width:100%}
.wl28-tv .detail-page-header{margin:0 0 8px}
.wl28-tv .detail-page-shell{grid-template-columns:minmax(0,22%) minmax(0,1fr);gap:16px;padding:12px;border-radius:12px;overflow:clip}
.wl28-tv .detail-page-shell>.detail-page-poster{width:100%;max-width:220px;align-self:start;margin:0;border-radius:10px}
.wl28-tv .detail-page-main h1{font-size:clamp(22px,3.8vw,42px);line-height:1.12;margin:0 0 4px;overflow-wrap:anywhere;outline:none!important}
.wl28-tv .detail-page-original,.wl28-tv .detail-page-meta{margin:4px 0 8px;font-size:14px;gap:5px}
.wl28-tv .detail-page-meta .detail-fact-chip{padding:4px 7px}
.wl28-tv .detail-page-main .detail-page-facts{font-size:13px;line-height:1.4;margin:8px 0}
.wl28-tv .detail-page-overview{font-size:14px;line-height:1.45;margin:8px 0}
.wl28-tv .detail-page-actions{gap:6px;margin:6px 0;display:flex;flex-wrap:wrap}
.wl28-tv .detail-primary-actions{position:sticky;top:calc(var(--wl28-head) + 4px);z-index:3;padding:6px;background:var(--panel);border-radius:8px}
.wl28-tv .detail-primary-actions #detailPlay{width:auto;min-width:112px}
.wl28-tv .detail-page-actions button,.wl28-tv .detail-page-actions a{font-size:13px;min-height:36px;padding:6px 9px;width:auto}
.wl28-tv #view-search .page-title{margin:0;font-size:24px}
.wl28-tv #view-search .page-sub{margin:3px 0}
.wl28-tv #view-search .b16-history{max-height:88px;overflow:auto;margin:4px 0}
.wl28-tv #view-search .tmdb-result{min-width:0;grid-template-columns:minmax(56px,76px) minmax(0,1fr) minmax(108px,25%);gap:8px;padding:6px}
.wl28-tv #view-search .tmdb-result-actions{min-width:0;max-width:100%}
.wl28-tv #view-search .tmdb-result-actions button{width:100%;min-width:0;max-width:100%;font-size:12px;padding:6px;overflow-wrap:anywhere}
.wl28-tv #modalBg:not(.rc6-editing){align-items:center!important;padding:12px!important}
.wl28-tv #modalBg:not(.rc6-editing) #modal{box-sizing:border-box;max-height:calc(100vh - 32px)!important;width:min(1080px,94vw)!important;scroll-padding-block:12px!important;overflow-y:auto;overflow-x:hidden}
.wl28-tv #modal .b18-source-tabs{position:sticky;top:0;z-index:5;background:var(--panel);padding:4px;gap:4px}
.wl28-tv #modal .b18-source-tabs button{min-height:34px;padding:5px;font-size:13px}
.wl28-tv #modal .b18-source-pane{scroll-margin-top:92px}
.wl28-tv #modal .b18-source-pane button{scroll-margin-top:92px}
.wl28-tv #modal .b25-match{padding:6px}
.wl28-tv #modal .b24-center-rows,.wl28-tv #modal .b25-rows{min-width:0}
.wl28-tv #modal .b16-muted{font-size:12px;line-height:1.35}
/* Keep hidden sections hidden, including conditional shelves. */
.wl28-tv #view-home:not(.active){display:none!important}
.wl28-tv #view-home [hidden],.wl28-tv #view-home .hidden{display:none!important}
/* TV shelves and search cards use the room available beside the navigation rail. */
.wl28-tv .desktop-side .wl28-nav-label{min-width:0;white-space:normal;overflow-wrap:normal}
.wl28-tv #continueCarousel{grid-auto-columns:clamp(110px,12vw,180px);gap:10px}
.wl28-tv #continueCarousel .continue-card{display:grid;align-content:start;gap:5px;padding:4px;min-width:0}
.wl28-tv #continueCarousel .continue-card>.poster{height:auto;min-height:0;aspect-ratio:5/6;max-height:34vh;background-position:center 25%}
.wl28-tv #continueCarousel .card-info{padding:0;min-width:0;overflow-wrap:anywhere}
.wl28-tv #continueCarousel .continue-open:not(.poster),.wl28-tv #continueCarousel .continue-menu,.wl28-tv #continueCarousel .continue-quick{min-height:34px;margin:0;padding:4px 6px;white-space:normal}
.wl28-tv #continueCarousel .continue-open:not(.poster){text-align:left;overflow-wrap:anywhere;background:transparent;color:var(--text);border:0;width:100%}
.wl28-tv #continueCarousel .poster-title{display:none}
.wl28-tv #continueCarousel .continue-reset,.wl28-tv #continueCarousel .continue-quick,.wl28-tv #continueCarousel .continue-time{display:none}
.wl28-tv #continueCarousel .continue-menu{justify-self:end;min-width:40px}
.wl28-tv #view-home>.hero .hero-count,.wl28-tv #view-home #heroCount,.wl28-tv #view-home>#homeStats{display:none}
.wl28-tv .detail-page-shell>.detail-page-backdrop{display:block;max-height:360px;opacity:.34}
.wl28-tv .detail-page-main,.wl28-tv .detail-page-poster{position:relative}
.wl28-tv .tv-detail-more summary{cursor:pointer;min-height:36px;padding:6px 9px;width:fit-content}
.wl28-tv #modalBg:has(>#modal.tv-source-screen):not(.rc6-editing){padding:0!important}
.wl28-tv #modalBg:not(.rc6-editing)>#modal.tv-source-screen{max-width:none!important;width:100vw!important;height:100dvh;max-height:100dvh!important;border-radius:0;padding:12px clamp(14px,2.4vw,36px)!important}
.wl28-tv #modal.tv-source-screen .b103-source-layout{grid-template-columns:minmax(116px,19%) minmax(0,1fr);gap:14px}
.wl28-tv #modal.tv-source-screen #b38SourceHint,.wl28-tv #modal.tv-source-screen .b24-provider-config{display:none}
.wl28-tv #modal.tv-source-screen #b45SourceCenter{justify-self:start;margin:0}
.wl28-tv #modal.tv-source-screen #playbackSetupTarget,.wl28-tv #modal.tv-source-screen #b24OnlinePane>legend+p{display:none}
.wl28-tv #modal.tv-source-screen .b18-source-tabs{position:static;grid-template-columns:repeat(auto-fit,minmax(115px,1fr))}
.wl28-tv #modal.tv-source-screen .tv-source-filters summary{cursor:pointer;min-height:34px;padding:7px 8px;width:fit-content}
.wl28-tv #modal.tv-source-screen .b24-variant-filters{margin-block:4px;grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}
.wl28-tv #modal.tv-source-screen .b24-variant-filters select,.wl28-tv #modal.tv-source-screen .b24-variant-filters input{min-height:34px;padding:5px 8px}

.wl28-tv #b16Shelves .section:has(.carousel.favorites-empty){display:none}
.wl28-tv #b23FocusPreview{grid-template-columns:minmax(0,1fr) clamp(106px,16vw,172px);padding:16px 24px;margin:0;gap:12px;min-height:194px}
.wl28-tv #b23FocusPreview:has(#b23PreviewArt[hidden]){grid-template-columns:minmax(0,1fr)}
.wl28-tv #b23PreviewArt{max-height:162px}
.wl28-tv #b23PreviewTitle{font-size:clamp(24px,3.8vw,52px)}
.wl28-tv #b23PreviewDesc{-webkit-line-clamp:2;margin:4px 0}
.wl28-tv #b23FocusPreview .b16-actions{margin:4px 0}
.wl28-tv .b101-tv-discovery{display:flex;flex:0 0 100%;flex-wrap:wrap;gap:8px}
.wl28-tv #homeStats .stat{padding:8px}
.wl28-tv #homeStats .stat strong{font-size:22px}
.wl28-tv #searchResults{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(158px,100%),1fr));align-items:start;gap:10px}
.wl28-tv #searchResults .tmdb-result{grid-template-columns:minmax(0,1fr);padding:7px}
.wl28-tv #searchResults .tmdb-result-poster{width:100%;height:auto;aspect-ratio:2/3;background-size:cover}
.wl28-tv #searchResults .tmdb-result-overview{display:none}
.wl28-tv #searchResults .tmdb-result-body{min-width:0;overflow-wrap:anywhere}
.wl28-tv #catalogDiscoveryResults{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(158px,100%),1fr));align-items:start;gap:10px}
.wl28-tv #catalogDiscoveryResults .b23-discovery-row{display:grid;grid-template-columns:minmax(0,1fr);padding:4px;gap:6px;min-width:0}
.wl28-tv #catalogDiscoveryResults .b23-discovery-row>button{text-align:left;overflow-wrap:anywhere}
.wl28-tv .b101-discovery-poster{display:block;aspect-ratio:2/3;background:#20262c center/cover;border-radius:8px;margin-bottom:6px}
.wl28-tv #catalogDiscoveryResults .b23-discovery-actions{display:grid;grid-template-columns:minmax(0,1fr)}

.b100-art-status{font-size:12px;line-height:1.4;overflow-wrap:anywhere;color:var(--muted)}

`;
  style.textContent+=`
/* Cinema candidate: card-centric focus and compact TV shelves. */
.wl28-tv #view-home>.hero{padding:0 0 6px;min-height:0;border-bottom:1px solid var(--line);border-radius:0;background:none}
.wl28-tv #view-home>.hero h1{font-size:clamp(20px,2.1vw,30px);letter-spacing:-.02em}
.wl28-tv #view-home>.hero #randomBtn{font-size:13px;min-height:36px;padding:6px 12px}
.wl28-tv #b16Shelves .section-head{min-height:32px;align-items:center}
.wl28-tv #b16Shelves .carousel{grid-auto-columns:clamp(108px,12.5vw,176px);gap:10px;padding:5px 3px 8px;scroll-padding-inline:6px}
.wl28-tv #b16Shelves .media-card{min-width:0;border-radius:8px;gap:4px;padding:3px;position:relative}
.wl28-tv #b16Shelves .media-card>.poster{height:auto;min-height:0;aspect-ratio:2/3;max-height:38vh;background-position:center;background-size:cover;border-radius:6px}
.wl28-tv #b16Shelves .media-card.continue-card>.poster{aspect-ratio:5/6;max-height:30vh}
.wl28-tv #b16Shelves .media-card:focus-within{outline:2px solid #ffdb66;outline-offset:-2px;background:#282722}
.wl28-tv #b16Shelves .card-info{padding:3px 4px;gap:2px;min-width:0;overflow:hidden}
.wl28-tv #b16Shelves .card-info b,.wl28-tv #b16Shelves .card-info .detail-title{font-size:clamp(12px,1.3vw,16px);line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-align:left;padding:0;min-height:0}
.wl28-tv #b16Shelves .card-info .original-line{display:none}
.wl28-tv #b16Shelves .card-info .detail-title{border:0;background:transparent;box-shadow:none}
.wl28-tv #b16Shelves .poster-title{display:none}
.wl28-tv #b16Shelves .carousel-nav{display:none!important}
.wl28-tv #view-search .tmdb-result-actions .tmdb-preview-open{display:none}
.wl28-tv #view-home .continue-menu{min-height:32px;padding:3px 8px;font-size:12px;justify-self:start}
.wl28-tv #view-home .continue-menu:focus{outline-offset:0!important}
.wl28-tv .detail-primary-actions{position:static;z-index:auto}
.wl28-tv #modal.tv-source-screen{scroll-padding-block:12px!important}
.wl28-tv #modal.tv-source-screen .b18-source-tabs{position:static!important;z-index:auto!important}
.wl28-tv #modal.tv-source-screen .b18-source-pane,.wl28-tv #modal.tv-source-screen .b18-source-pane button{scroll-margin-top:12px}
`;
  style.textContent+=`
/* Readable shelf metadata and compact configuration on a remote-controlled screen. */
.wl28-tv #b16Shelves .carousel{grid-auto-columns:clamp(116px,12.2vw,176px);gap:10px}
.wl28-tv[data-poster-size="small"] #b16Shelves .carousel{grid-auto-columns:clamp(100px,10.8vw,146px)}
.wl28-tv[data-poster-size="large"] #b16Shelves .carousel{grid-auto-columns:clamp(128px,13.4vw,202px)}
.wl28-tv #b16Shelves .media-card>.poster{max-height:36vh}
.wl28-tv[data-poster-size="large"] #b16Shelves .media-card>.poster{max-height:42vh}
.wl28-tv #b16Shelves .media-card.continue-card>.poster{aspect-ratio:4/5;max-height:34vh}
.wl28-tv #b16Shelves .media-card>.poster:not([style*="background-image"]){background:linear-gradient(145deg,#293747,#182028 60%,#12191f)}
.wl28-tv #b16Shelves .media-card:focus-within{outline:3px solid #ffdb66;outline-offset:-3px}
.wl28-tv #b16Shelves .media-card:focus-within>.detail-poster:focus{outline:none!important}
.wl28-tv #b16Shelves .card-info :is(b,.detail-title){font-size:clamp(14px,1.35vw,19px)}
.wl28-tv #modal.tv-source-screen .b18-source-card{min-height:44px;text-align:left;overflow-wrap:anywhere}
.wl28-tv #modal .b24-center-rows{gap:6px;margin-block:6px}
.wl28-tv #modal .b24-center-row{gap:6px;margin-block:2px;padding:8px}
.wl28-tv #modal .b24-center-row button{min-height:40px}
@media (max-height:540px){.wl28-tv #b16Shelves .carousel{grid-auto-columns:clamp(106px,12.6vw,146px)}}
`;
  document.head.append(style);
  const heading=document.querySelector('#view-home>.hero h1');if(heading)heading.textContent='Главная';
  const names={home:'Главная',list:'Мой список',search:'Поиск',profile:'Профиль'};
  for(const b of rail.querySelectorAll('button')){
    const name=names[b.dataset.view]||(b.id==='deskAdd'?'Добавить':'');if(!name)continue;
    const label=document.createElement('span');label.className='wl28-nav-label';label.textContent=name;b.append(label);b.setAttribute('aria-label',name);
  }
  rail.setAttribute('aria-label','Разделы Watchlist');
  const oldFocus=focusTvElement, oldDirection=handleTvDirection, oldFocusable=isTvFocusable;
  // Poster and title open the same item. Keep the title readable and pointer-operable,
  // but make it one D-pad/Tab stop on native TV. Distinct actions remain accessible.
  const duplicateSelector='.media-card .detail-title,.row .detail-title,.tmdb-result .tmdb-result-title,.tmdb-result-actions .tmdb-preview-open';
  function primaryFor(element){
    if(!element?.matches?.(duplicateSelector)||!element.closest('.view'))return element;
    const card=element.closest('.media-card,.row,.tmdb-result');
    const poster=card?.querySelector('.detail-poster,.tmdb-result-poster');
    return oldFocusable(poster)?poster:element;
  }
  isTvFocusable=function(element){return oldFocusable(element)&&primaryFor(element)===element};
  function updateCardStops(){
    for(const element of document.querySelectorAll('.view :is('+duplicateSelector+')')){
      if(primaryFor(element)!==element)element.tabIndex=-1;
      else if(element.tabIndex===-1)element.removeAttribute('tabindex');
    }
  }
  let cardFrame=0;
  const scheduleCardStops=()=>{if(!cardFrame)cardFrame=requestAnimationFrame(()=>{cardFrame=0;updateCardStops()})};
  new MutationObserver(scheduleCardStops).observe(document.querySelector('.app')||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
  updateCardStops();
  const isChrome=e=>!!e&&(rail.contains(e)||tools.contains(e));
  const viewRoot=()=>document.getElementById('view-'+currentView);
  const controls=()=>{const v=viewRoot();return v?tvFocusableElements(v):[]};
  const menu=()=>tvFocusableElements(rail);
  const topControls=()=>tvFocusableElements(tools);
  const selectedMenu=()=>menu().find(b=>b.classList.contains('active'))||menu()[0];
  const remembered=new Map();
  const validContent=e=>!!e&&e.isConnected&&viewRoot()?.contains(e)&&isTvFocusable(e);
  function remember(e){
    const card=e.closest('.media-card,.row,.tmdb-result');
    const shelf=card?.closest('.carousel')?.id||'';
    const key=card?.dataset.progressKey||card?.dataset.id||card?.querySelector('.detail-poster,.tmdb-result-poster')?.id||'';
    const selector=e.matches('.continue-menu')?'.continue-menu':e.matches('.detail-poster,.tmdb-result-poster')?'.detail-poster,.tmdb-result-poster':null;
    remembered.set(currentView,{element:e,shelf,key,selector,id:e.id});
  }
  function rememberedContent(){
    const last=remembered.get(currentView),root=viewRoot();if(!last||!root)return null;
    if(validContent(last.element))return last.element;
    const scope=last.shelf?document.getElementById(last.shelf):root;
    if(last.key&&last.selector&&scope&&root.contains(scope)){
      const card=[...scope.querySelectorAll('.media-card,.row,.tmdb-result')].find(c=>(c.dataset.progressKey||c.dataset.id||c.querySelector('.detail-poster,.tmdb-result-poster')?.id)===last.key);
      const target=card?.querySelector(last.selector);if(validContent(target))return target;
      // Do not reuse index-derived IDs for a different Continue Watching item.
      if(last.key)return null;
    }
    const target=last.id?document.getElementById(last.id):null;
    return validContent(target)?target:null;
  }
  const visible=e=>{if(!validContent(e))return false;const r=e.getBoundingClientRect(),clip=e.closest('.carousel')?.getBoundingClientRect();return r.bottom>header.getBoundingClientRect().bottom+4&&r.top<innerHeight-4&&r.right>Math.max(rail.getBoundingClientRect().right,clip?.left||0)&&r.left<Math.min(innerWidth,clip?.right||innerWidth);};
  const byPosition=(a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top||a.getBoundingClientRect().left-b.getBoundingClientRect().left;
  const returnContent=()=>{
    const last=rememberedContent(),list=controls();
    if(currentView==='home'){
      if(visible(last)&&last.closest('.media-card'))return last;
      const allPosters=list.filter(e=>e.matches('.media-card .detail-poster'));
      if(validContent(last)&&last.closest('.media-card'))return last;
      // A rail item is vertically centred; geometric distance to it is not the
      // reading order of the home shelves. Always enter the first visible card.
      const posters=allPosters.filter(visible).sort(byPosition);
      if(posters.length)return posters[0];
      if(allPosters.length)return allPosters.sort(byPosition)[0];
    }
    if(visible(last))return last;
    return list.filter(visible).sort(byPosition)[0]||list[0]||null;
  };
  // Avoid the original scrollIntoView on fixed chrome: it can jump the page to the top/bottom.
  focusTvElement=function(e){
    e=primaryFor(e);
    if(!isTvFocusable(e))return false;
    if(!tvfixModalOpen()&&currentView!=='player'&&isChrome(e)){
      const x=scrollX,y=scrollY;e.dataset.tvFocusable='true';e.focus({preventScroll:true});if(scrollX!==x||scrollY!==y)scrollTo(x,y);return document.activeElement===e;
    }
    const ok=oldFocus(e);
    if(ok&&!tvfixModalOpen()&&currentView!=='player'&&validContent(e)){
      remember(e);
      const top=header.getBoundingClientRect().bottom+10,bottom=innerHeight-10;
      const card=e.closest('.row,.media-card,.tmdb-result'),bounds=card?.getBoundingClientRect();
      const r=bounds&&bounds.height<=bottom-top?bounds:e.getBoundingClientRect();
      if(r.top<top)scrollBy(0,r.top-top);
      else if(r.bottom>bottom)scrollBy(0,Math.min(r.bottom-bottom,r.top-top));
    }
    return ok;
  };
  document.addEventListener('focusin',event=>{
    if(tvfixModalOpen()||currentView==='player')return;
    const primary=primaryFor(event.target);
    if(primary!==event.target){focusTvElement(primary);return;}
    if(validContent(primary))remember(primary);
  });
  function go(event,target){event.preventDefault();event.stopPropagation();if(target)focusTvElement(target);}
  function nearestHeader(active){return tvDirectionalCandidate(active,'up',topControls())||topControls()[0];}
  function alignedLeft(active,candidates){const a=active.getBoundingClientRect();return candidates.filter(e=>{if(e===active)return false;const r=e.getBoundingClientRect();return (r.left+r.right)<(a.left+a.right)-6&&r.bottom>a.top+2&&r.top<a.bottom-2;});}
  const shelfHeaderOrigins=new WeakMap();
  function homeShelfTarget(active,direction,list){
    const host=document.getElementById('b16Shelves');
    if(!host||currentView!=='home')return null;
    const card=active.closest('.media-card');
    if(card){
      // Continue has a separate, real action menu; no duplicate title stop.
      const primary=card.querySelector('.detail-poster'),menu=card.querySelector('.continue-menu');
      if(direction==='up'&&active===menu&&isTvFocusable(primary))return primary;
      if(direction==='down'&&active===primary&&isTvFocusable(menu))return menu;
    }
    const shelves=[...host.children];
    const current=shelves.find(section=>section.contains(active));
    const entries=section=>list.filter(e=>section.contains(e)&&e.matches('.detail-poster,.row-poster'));
    const controlsIn=section=>list.filter(e=>section.contains(e)&&!e.matches('.carousel-nav'));
    const nearest=pool=>{
      const rect=active.getBoundingClientRect();
      const center=e=>{const r=e.getBoundingClientRect();return (r.left+r.right)/2};
      return pool.sort((a,b)=>Math.abs(center(a)-(rect.left+rect.right)/2)-Math.abs(center(b)-(rect.left+rect.right)/2))[0];
    };
    const firstShelf=()=>shelves.map(section=>entries(section)[0]).find(Boolean)||
      shelves.map(section=>controlsIn(section)[0]).find(Boolean);
    const preview=host.parentElement.querySelector('#b23FocusPreview');
    const previewAction=list.find(element=>preview?.contains(element));
    if(!current){
      if(direction==='down'&&active.closest('.hero'))return firstShelf();
      if(preview?.contains(active))return direction==='down'?firstShelf():list.find(element=>element.closest('.hero'));
      return null;
    }
    const heading=active.closest('.section-head');
    const posters=entries(current);
    if(heading&&direction==='down'&&posters.length){
      const origin=shelfHeaderOrigins.get(current);return posters.includes(origin)?origin:posters.find(visible)||posters[0];
    }
    if(!heading&&direction==='up'&&active===posters[0]){
      // Access 'All' from the first card, not from every card or on Down.
      const headerActions=controlsIn(current).filter(e=>e.closest('.section-head'));
      if(headerActions.length){shelfHeaderOrigins.set(current,active);return nearest(headerActions);}
    }
    const index=shelves.indexOf(current);
    const adjacent=direction==='down'?shelves.slice(index+1):shelves.slice(0,index).reverse();
    for(const section of adjacent){
      const target=nearest(entries(section))||controlsIn(section)[0];
      if(target)return target;
    }
    if(direction==='up')return previewAction||list.find(e=>e.closest('.hero'))||active;
    return tvDirectionalCandidate(active,direction,list.filter(e=>!host.contains(e)&&!e.closest('.hero')))||active;
  }
  handleTvDirection=function(event){
    const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
    if(event.defaultPrevented||!keys.includes(event.key)||tvfixModalOpen()||currentView==='player'||isTvEditable(event.target))return oldDirection(event);
    const active=document.activeElement, direction=event.key.slice(5).toLowerCase();
    if(rail.contains(active)){
      const list=menu(),i=list.indexOf(active);
      if(direction==='up')return go(event,list[i-1]||topControls()[0]);
      if(direction==='down')return go(event,list[i+1]||active);
      if(direction==='right')return go(event,returnContent()||topControls()[0]);
      return go(event,active);
    }
    if(tools.contains(active)){
      if(direction==='up')return oldDirection(event); // native test/update toolbar
      if(direction==='down')return go(event,returnContent()||selectedMenu());
      const list=topControls(),i=list.indexOf(active);
      return go(event,direction==='left'?(list[i-1]||selectedMenu()):(list[i+1]||active));
    }
    if(!validContent(active))return go(event,returnContent()||selectedMenu());
    const list=controls();
    if(direction==='left'||direction==='right'){
      const neighbor=tvCarouselNeighbor(active,direction);
      if(neighbor)return go(event,neighbor);
      if(direction==='left'){
        const peers=alignedLeft(active,list);
        const fallback=currentView==='detail'?active:selectedMenu();
        return go(event,neighbor===false||!peers.length?fallback:tvDirectionalCandidate(active,direction,peers)||fallback);
      }
      if(neighbor===false)return go(event,active);
      return go(event,tvDirectionalCandidate(active,direction,list)||active);
    }
    const result=currentView==='search'&&active.closest('#searchResults .tmdb-result');
    const actions=result?list.filter(e=>result.contains(e)):[];
    const step=actions.indexOf(active)+(direction==='down'?1:-1);
    const target=(result&&actions.includes(active)?actions[step]:null)||homeShelfTarget(active,direction,list)||tvDirectionalCandidate(active,direction,list);
    return go(event,target||(direction==='up'?nearestHeader(active):active));
  };
  // Menu focus is intentionally separate from content scroll position. Back from a main page
  // first reveals the rail; pressing Back again on the rail uses the original app behavior.
  const oldBack=window.__watchlist27Back;
  window.__watchlist27Back=function(){
    if(oldBack&&oldBack())return true;
    if(currentView==='detail'&&typeof backFromDetailPage==='function'){backFromDetailPage();return true;}
    if(['home','list','search','profile'].includes(currentView)&&!isChrome(document.activeElement)&&!isTvEditable(document.activeElement)&&selectedMenu())return focusTvElement(selectedMenu());
    return false;
  };
  if(typeof b16ApplyShelves==='function')b16ApplyShelves();
  document.querySelectorAll('#continueCarousel .continue-menu').forEach(button=>{button.hidden=false;button.textContent='Действия';});
  window.__watchlist28Installed=true;
  return 'installed';
})();
