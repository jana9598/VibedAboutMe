/**
 * Library page JavaScript - handles tab switching with hash routing
 * Follows CONVENTIONS.md guidelines: no inline JS, proper naming, accessibility
 */

document.addEventListener('DOMContentLoaded', () => {
  // Theme switcher: keep the choice across the static site's pages.
  const initThemeSwitcher = () => {
    const buttons = document.querySelectorAll('.theme-button[data-theme]');
    if (!buttons.length) return;

    const validThemes = ['rainbow', 'night', 'garden'];
    let savedTheme = 'rainbow';

    try {
      const storedTheme = localStorage.getItem('jana-theme');
      if (validThemes.includes(storedTheme)) savedTheme = storedTheme;
    } catch (error) {
      savedTheme = 'rainbow';
    }

    const applyTheme = (theme) => {
      if (!validThemes.includes(theme)) return;

      document.documentElement.dataset.theme = theme;
      buttons.forEach((button) => {
        const isActive = button.dataset.theme === theme;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    };

    buttons.forEach((button) => {
      button.addEventListener('click', () => {
        const theme = button.dataset.theme;
        applyTheme(theme);

        try {
          localStorage.setItem('jana-theme', theme);
        } catch (error) {
          // The theme still applies for this page when storage is unavailable.
        }
      });
    });

    applyTheme(savedTheme);
  };

  initThemeSwitcher();

  const setMatchCardStatus = (card, message) => {
    const status = card.querySelector('.team-match-state');
    status.textContent = message;
    status.hidden = false;
    card.querySelector('[data-match-date]').hidden = true;
    card.querySelector('[data-match-score]').hidden = true;
    card.querySelector('[data-matchday]').hidden = true;
  };

  // Reveal the three match faces together, keeping each card's team colour in the border.
  const initTeamResultsToggle = () => {
    const button = document.querySelector('.team-results-toggle');
    const cards = Array.from(document.querySelectorAll('.team-card--match'));
    if (!button || !cards.length) return;

    let areResultsVisible = false;
    let isTransitioning = false;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const setFaceAccessibility = (card, showResults) => {
      const front = card.querySelector('.team-card-front');
      const back = card.querySelector('.team-card-back');
      front.setAttribute('aria-hidden', showResults ? 'true' : 'false');
      back.setAttribute('aria-hidden', showResults ? 'false' : 'true');
      front.inert = showResults;
      back.inert = !showResults;
    };

    const waitForOpacityTransition = (face) => {
      const hasTransition = getComputedStyle(face).transitionDuration
        .split(',')
        .some((duration) => Number.parseFloat(duration) > 0);
      if (!hasTransition) return Promise.resolve();

      return new Promise((resolve) => {
        let timeoutId;
        const finish = (event) => {
          if (event && (event.target !== face || event.propertyName !== 'opacity')) return;
          face.removeEventListener('transitionend', finish);
          face.removeEventListener('transitioncancel', finish);
          document.removeEventListener('visibilitychange', scheduleFallback);
          window.removeEventListener('focus', scheduleFallback);
          window.removeEventListener('blur', scheduleFallback);
          if (timeoutId) window.clearTimeout(timeoutId);
          resolve();
        };
        const scheduleFallback = () => {
          if (timeoutId) window.clearTimeout(timeoutId);
          timeoutId = null;
          if (document.visibilityState === 'visible' && document.hasFocus()) {
            timeoutId = window.setTimeout(() => finish(), 1000);
          }
        };

        face.addEventListener('transitionend', finish);
        face.addEventListener('transitioncancel', finish);
        document.addEventListener('visibilitychange', scheduleFallback);
        window.addEventListener('focus', scheduleFallback);
        window.addEventListener('blur', scheduleFallback);
        scheduleFallback();
      });
    };

    const setButtonState = (showResults) => {
      areResultsVisible = showResults;
      button.textContent = showResults ? 'Show teams' : 'Show latest results';
      button.setAttribute('aria-expanded', showResults ? 'true' : 'false');
      button.removeAttribute('aria-disabled');
      isTransitioning = false;
    };

    const showResultsImmediately = (showResults) => {
      cards.forEach((card) => {
        card.classList.toggle('is-results-visible', showResults);
        setFaceAccessibility(card, showResults);
      });
    };

    cards.forEach((card) => setFaceAccessibility(card, false));

    button.addEventListener('click', async () => {
      if (isTransitioning) return;

      isTransitioning = true;
      button.setAttribute('aria-disabled', 'true');
      const showResults = !areResultsVisible;

      if (reducedMotion.matches) {
        showResultsImmediately(showResults);
        setButtonState(showResults);
        return;
      }

      if (showResults) {
        const frontFades = cards.map((card) => waitForOpacityTransition(card.querySelector('.team-card-front')));
        cards.forEach((card) => card.classList.add('is-results-visible'));
        await Promise.all(frontFades);
        cards.forEach((card) => setFaceAccessibility(card, true));

        await Promise.all(cards.map((card) => waitForOpacityTransition(card.querySelector('.team-card-back'))));
      } else {
        const resultFades = cards.map((card) => waitForOpacityTransition(card.querySelector('.team-card-back')));
        cards.forEach((card) => card.classList.remove('is-results-visible'));
        await Promise.all(resultFades);
        cards.forEach((card) => setFaceAccessibility(card, false));

        await Promise.all(cards.map((card) => waitForOpacityTransition(card.querySelector('.team-card-front'))));
      }

      setButtonState(showResults);
    });
  };

  // Latest match cards: load the current-season results for the selected HSV teams.
  const initTeamMatchCards = async () => {
    const cards = document.querySelectorAll('.team-card--match[data-league-shortcut][data-team-id]');
    if (!cards.length) return;

    const fetchJson = async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Match data request failed.');
      return response.json();
    };

    const seasonDate = new Date();
    const season = seasonDate.getMonth() >= 7 ? seasonDate.getFullYear() : seasonDate.getFullYear() - 1;
    const dateFormatter = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const setStatus = (card, message) => {
      setMatchCardStatus(card, message);
    };

    const loadCardResult = async (card, league) => {
      if (!league) {
        setStatus(card, 'League data is not available yet.');
        return;
      }

      try {
        const teamId = encodeURIComponent(card.dataset.teamId);
        const [match, groups] = await Promise.all([
          fetchJson(`https://api.openligadb.de/getlastmatchbyleagueteam/${league.leagueId}/${teamId}`),
          fetchJson(`https://api.openligadb.de/getavailablegroups/${league.leagueShortcut}/${season}`).catch(() => []),
        ]);

        const resultTypes = ['After90Minutes', 'AfterExtraTime', 'AfterPenalties'];
        const results = Array.isArray(match.matchResults) ? match.matchResults : [];
        const finalResult = results
          .filter((result) => resultTypes.includes(result.resultTypeKind))
          .sort((first, second) => second.resultOrderID - first.resultOrderID)[0];

        if (!match.team1 || !match.team2 || !finalResult) {
          setStatus(card, 'No completed match result is available yet.');
          return;
        }

        const homeTeam = card.querySelector('[data-home-team]');
        const awayTeam = card.querySelector('[data-away-team]');
        const homeScore = card.querySelector('[data-home-score]');
        const awayScore = card.querySelector('[data-away-score]');
        const date = card.querySelector('[data-match-date]');
        const matchday = card.querySelector('[data-matchday]');
        const matchDate = new Date(match.matchDateTime || match.matchDateTimeUTC);
        const totalMatchdays = groups.reduce((total, group) => Math.max(total, Number(group.groupOrderID) || 0), 0);
        const currentMatchday = match.group && Number(match.group.groupOrderID);

        homeTeam.textContent = match.team1.shortName || match.team1.teamName;
        awayTeam.textContent = match.team2.shortName || match.team2.teamName;
        homeScore.textContent = finalResult.pointsTeam1;
        awayScore.textContent = finalResult.pointsTeam2;
        date.textContent = dateFormatter.format(matchDate);
        matchday.textContent = currentMatchday
          ? `Matchday ${currentMatchday} / ${totalMatchdays || '—'}`
          : `Matchday unavailable / ${totalMatchdays || '—'}`;

        card.querySelector('.team-match-state').hidden = true;
        date.hidden = false;
        card.querySelector('[data-match-score]').hidden = false;
        matchday.hidden = false;
      } catch (error) {
        setStatus(card, 'Match results are unavailable right now.');
      }
    };

    try {
      const leagues = await fetchJson(`https://api.openligadb.de/getavailableleagues/${season}`);
      await Promise.all(Array.from(cards, (card) => {
        const league = leagues.find((item) => item.leagueShortcut === card.dataset.leagueShortcut);
        return loadCardResult(card, league);
      }));
    } catch (error) {
      cards.forEach((card) => setStatus(card, 'Match results are unavailable right now.'));
    }
  };

  // Latest Bears result: read the small, scheduled data file from the public repository.
  const initBearsMatchCard = async () => {
    const card = document.querySelector('.team-card--bears.team-card--match');
    if (!card) return;

    try {
      const remoteDataUrl = 'https://raw.githubusercontent.com/jana9598/VibedAboutMe/main/docs/data/bears-latest.json';
      const localPreview = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const dataUrls = localPreview
        ? ['data/bears-latest.json', remoteDataUrl]
        : [remoteDataUrl, 'data/bears-latest.json'];
      let match = null;

      for (let index = 0; index < dataUrls.length; index += 1) {
        try {
          const response = await fetch(dataUrls[index]);
          if (response.ok) {
            match = await response.json();
            break;
          }
        } catch (error) {
          if (index === dataUrls.length - 1) throw error;
        }
      }

      if (!match) throw new Error('Bears result request failed.');

      const homeScore = Number(match.homeScore);
      const awayScore = Number(match.awayScore);
      if (!match.homeTeam || !match.awayTeam || !match.date || !Number.isFinite(homeScore) || !Number.isFinite(awayScore)) {
        setMatchCardStatus(card, 'No completed Bears result is available yet.');
        return;
      }

      const date = new Date(`${match.date}T00:00:00Z`);
      const dateFormatter = new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
      const postseasonLabels = {
        WC: 'Wild Card',
        DIV: 'Divisional Round',
        CON: 'Conference Championship',
        SB: 'Super Bowl',
      };

      card.querySelector('[data-home-team]').textContent = match.homeTeam;
      card.querySelector('[data-away-team]').textContent = match.awayTeam;
      card.querySelector('[data-home-score]').textContent = homeScore;
      card.querySelector('[data-away-score]').textContent = awayScore;
      card.querySelector('[data-match-date]').textContent = dateFormatter.format(date);
      card.querySelector('[data-matchday]').textContent = match.gameType === 'REG'
        ? `Week ${match.week} / ${match.regularSeasonWeeks}`
        : postseasonLabels[match.gameType] || 'NFL postseason';

      card.querySelector('.team-match-state').hidden = true;
      card.querySelector('[data-match-date]').hidden = false;
      card.querySelector('[data-match-score]').hidden = false;
      card.querySelector('[data-matchday]').hidden = false;
    } catch (error) {
      setMatchCardStatus(card, 'Bears results are unavailable right now.');
    }
  };

  initTeamResultsToggle();
  initTeamMatchCards();
  initBearsMatchCard();

  const tabList = document.querySelectorAll('[role="tab"]');
  const panels = document.querySelectorAll('[role="tabpanel"]');

  // Initialize tab state based on hash (only on pages with tabs)
  const init = () => {
    if (!tabList.length) return;
    const hash = location.hash.slice(1) || 'books';
    const activeTab = document.getElementById(`tab-${hash}`);
    
    if (activeTab) {
      activateTab(hash);
    } else {
      activateTab('books');
    }
  };

  // Activate specific tab by ID
  const activateTab = (tabId) => {
    const fullTabId = `tab-${tabId}`;
    const fullPanelId = `panel-${tabId}`;

    tabList.forEach(tab => {
      tab.classList.toggle('is-active', tab.id === fullTabId);
      tab.setAttribute('aria-selected', tab.id === fullTabId);
    });

    panels.forEach(panel => {
      panel.classList.toggle('hidden', panel.id !== fullPanelId);
      panel.setAttribute('aria-hidden', panel.id !== fullPanelId);
    });

    history.replaceState(null, '', `#${tabId}`);
  };

  // Handle keyboard navigation
  const handleKeydown = (e) => {
    if (!tabList.length) return;
    
    const activeTab = tabList.querySelector('[aria-selected="true"]');
    if (!activeTab) return;
    
    const currentIndex = Array.from(tabList).indexOf(activeTab);
    let newIndex = currentIndex;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        newIndex = (currentIndex - 1 + tabList.length) % tabList.length;
        break;
      case 'ArrowRight':
        e.preventDefault();
        newIndex = (currentIndex + 1) % tabList.length;
        break;
      case 'Home':
        e.preventDefault();
        newIndex = 0;
        break;
      case 'End':
        e.preventDefault();
        newIndex = tabList.length - 1;
        break;
    }

    activateTab(tabList[newIndex].id.replace('tab-', ''));
  };

  // Event listeners
  tabList.forEach(tab => {
    tab.addEventListener('click', () => activateTab(tab.id.replace('tab-', '')));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateTab(tab.id.replace('tab-', ''));
      }
    });
  });

  // Initialize on load
  init();

  // Scroll-aware navbar: collapse to a thin pill when scrolled down
  const navContent = document.querySelector('.nav-content');
  if (navContent) {
    const collapseThreshold = 100;
    let ticking = false;

    const updateNav = () => {
      const collapsed = window.scrollY > collapseThreshold;
      navContent.classList.toggle('is-collapsed', collapsed);
      const topNavbar = document.querySelector('.top-navbar');
      if (topNavbar) topNavbar.classList.toggle('is-collapsed', collapsed);
      ticking = false;
    };

    window.addEventListener('scroll', () => {
      if (!ticking) {
        requestAnimationFrame(updateNav);
        ticking = true;
      }
    }, { passive: true });

    updateNav();
  }

  // Postcard drawing: brush, eraser and colour palette on a canvas
  const initPostcardDrawing = () => {
    const canvas = document.getElementById('postcard-canvas');
    if (!canvas || !canvas.getContext) return;

    const ctx = canvas.getContext('2d');
    const toolButtons = document.querySelectorAll('.postcard-tool-group [data-tool]');
    const swatches = document.querySelectorAll('.colour-swatch');
    const brushButton = document.querySelector('[data-tool="brush"]');
    const activeSwatch = document.querySelector('.colour-swatch.is-active');
    const clearButton = document.getElementById('clear-canvas');

    if (!brushButton || !activeSwatch) return;

    let tool = 'brush';
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;
    let colour = getComputedStyle(activeSwatch).backgroundColor;

    const markActive = (buttons, selected) => {
      buttons.forEach((button) => {
        const isActive = button === selected;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    };

    const getPosition = (event) => {
      const bounds = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
        y: (event.clientY - bounds.top) * (canvas.height / bounds.height),
      };
    };

    const stroke = (from, to) => {
      ctx.lineWidth = tool === 'eraser' ? 28 : 7;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = colour;
      ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    };

    const startDrawing = (event) => {
      event.preventDefault();
      isDrawing = true;
      const position = getPosition(event);
      lastX = position.x;
      lastY = position.y;
      stroke(position, position);
    };

    const draw = (event) => {
      if (!isDrawing) return;
      const position = getPosition(event);
      stroke({ x: lastX, y: lastY }, position);
      lastX = position.x;
      lastY = position.y;
    };

    const stopDrawing = () => {
      isDrawing = false;
    };

    toolButtons.forEach((button) => {
      button.addEventListener('click', () => {
        tool = button.dataset.tool;
        canvas.dataset.tool = tool;
        markActive(toolButtons, button);
      });
    });

    swatches.forEach((swatch) => {
      swatch.addEventListener('click', () => {
        colour = getComputedStyle(swatch).backgroundColor;
        markActive(swatches, swatch);

        if (tool === 'eraser') {
          tool = 'brush';
          canvas.dataset.tool = tool;
          markActive(toolButtons, brushButton);
        }
      });
    });

    if (clearButton) {
      clearButton.addEventListener('click', () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      });
    }

    canvas.addEventListener('pointerdown', startDrawing);
    canvas.addEventListener('pointermove', draw);
    canvas.addEventListener('pointerup', stopDrawing);
    canvas.addEventListener('pointerleave', stopDrawing);
    canvas.addEventListener('pointercancel', stopDrawing);
  };

  initPostcardDrawing();
  // Memory game: flip cards and match pairs
  const initMemoryGame = () => {
    const board = document.querySelector('.memory-grid');
    const movesDisplay = document.getElementById('memory-moves');
    const pairsDisplay = document.getElementById('memory-pairs');
    const statusDisplay = document.getElementById('memory-status');
    const restartButton = document.getElementById('memory-restart');

    if (!board || !movesDisplay || !pairsDisplay || !statusDisplay || !restartButton) return;

    const symbols = [
      { icon: '🍎', name: 'apple' },
      { icon: '🍋', name: 'lemon' },
      { icon: '🍇', name: 'grapes' },
      { icon: '🍓', name: 'strawberry' },
      { icon: '🐱', name: 'cat' },
      { icon: '🐶', name: 'dog' },
    ];

    const totalPairs = symbols.length;
    let firstCard = null;
    let secondCard = null;
    let lockBoard = false;
    let moves = 0;
    let matchedPairs = 0;
    let turnId = 0;

    const shuffle = (items) => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const updateStats = () => {
      movesDisplay.textContent = moves;
      pairsDisplay.textContent = matchedPairs;
    };

    const announce = (message, kind) => {
      statusDisplay.textContent = message;
      statusDisplay.className = 'memory-status' + (kind ? ' is-' + kind : '');
    };

    const resetTurn = () => {
      firstCard = null;
      secondCard = null;
      lockBoard = false;
    };

    const flipCard = (card) => {
      if (lockBoard || card.disabled || card === firstCard) return;

      card.classList.add('is-flipped');
      card.setAttribute('aria-label', `Card ${card.dataset.position}, ${card.dataset.name}`);

      if (!firstCard) {
        firstCard = card;
        return;
      }

      secondCard = card;
      moves += 1;
      updateStats();

      if (firstCard.dataset.name === secondCard.dataset.name) {
        firstCard.classList.add('is-matched');
        secondCard.classList.add('is-matched');
        firstCard.disabled = true;
        secondCard.disabled = true;
        matchedPairs += 1;
        updateStats();
        resetTurn();

        if (matchedPairs === totalPairs) {
          announce(`You found all ${totalPairs} pairs in ${moves} moves! 🎉`, 'success');
        } else {
          announce(`Match found: ${card.dataset.name}.`, null);
        }
      } else {
        lockBoard = true;
        const currentTurn = turnId;
        announce('No match. Try again.', null);

        setTimeout(() => {
          if (currentTurn !== turnId) return;
          firstCard.classList.remove('is-flipped');
          secondCard.classList.remove('is-flipped');
          firstCard.setAttribute('aria-label', `Card ${firstCard.dataset.position}`);
          secondCard.setAttribute('aria-label', `Card ${secondCard.dataset.position}`);
          resetTurn();
        }, 900);
      }
    };

    const buildBoard = () => {
      const deck = shuffle(symbols.flatMap((symbol) => [symbol, symbol]));
      board.textContent = '';

      deck.forEach((symbol, index) => {
        const item = document.createElement('li');
        const card = document.createElement('button');
        const front = document.createElement('span');
        const back = document.createElement('span');

        card.type = 'button';
        card.className = 'memory-card';
        card.dataset.position = index + 1;
        card.dataset.name = symbol.name;
        card.setAttribute('aria-label', `Card ${index + 1}`);

        front.className = 'memory-face memory-front';
        front.setAttribute('aria-hidden', 'true');
        front.textContent = '?';

        back.className = 'memory-face memory-back';
        back.setAttribute('aria-hidden', 'true');
        back.textContent = symbol.icon;

        card.append(front, back);
        card.addEventListener('click', () => flipCard(card));
        item.append(card);
        board.append(item);
      });
    };

    restartButton.addEventListener('click', () => {
      turnId += 1;
      resetTurn();
      moves = 0;
      matchedPairs = 0;
      updateStats();
      announce('', null);
      buildBoard();
    });

    buildBoard();
    updateStats();
  };

  initMemoryGame();

  // Trading card: flip on click (hover flips via CSS)
  const initTradingCard = () => {
    const card = document.querySelector('.trading-card');
    if (!card) return;

    card.addEventListener('click', () => {
      const flipped = card.classList.toggle('is-flipped');
      card.setAttribute('aria-pressed', flipped ? 'true' : 'false');
    });
  };

  initTradingCard();
});
