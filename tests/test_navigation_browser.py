import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


SCRIPT = Path(__file__).resolve().parents[1] / 'dist' / 'reply-leafmark.user.js'
FIXTURE = """
<style>
main { height: 450px; overflow-y: auto; }
#turns { position: relative; height: 2500px; }
article { position: absolute; width: 90%; }
</style>
<main data-app-action-timeline-scroll><div id="turns"></div></main>
<script>
const scroller = document.querySelector('main');
const turns = document.getElementById('turns');
function mount(numbers, skipOffscreenLayout = false) {
  turns.innerHTML = numbers.map(number => {
    const top = (number - 1) * 500;
    const style = skipOffscreenLayout && number < 5 ? 'style="display:none"' : '';
    return `<article data-turn-key="question-${number}" style="top:${top}px">
      <div data-chatgpt-search-unit-key="turn-${number}:user">Question ${number}</div>
    </article><article data-turn-key="reply-${number}" data-virtualized-turn
        style="top:${top + 70}px;height:395px">
      <div data-chatgpt-search-unit-key="turn-${number}:assistant" ${style}><div class="markdown">Answer ${number}</div></div>
    </article>`;
  }).join('');
}
mount([3, 4, 5], true);
scroller.scrollTop = scroller.scrollHeight;
let windowState = 'recent';
scroller.addEventListener('scroll', () => {
  if (windowState === 'recent' && scroller.scrollTop < 150) {
    windowState = 'history';
    mount([1, 2, 5]);
  } else if (windowState === 'history' && scroller.scrollTop > 750) {
    windowState = 'restored';
    mount([3, 4, 5]);
  }
});
</script>
"""

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CGP_CHROMIUM_PATH') or None)
    page = browser.new_page(viewport={'width': 1100, 'height': 700}, locale='en-US')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('https://chatgpt.com/**', lambda route: route.fulfill(content_type='text/html', body=FIXTURE))
    page.goto('https://chatgpt.com/c/navigation-fixture')
    page.add_script_tag(path=SCRIPT)

    markers = page.locator('.cgp-nav-marker')
    question = page.locator('.cgp-nav-question')
    answer = page.locator('.cgp-nav-answer')
    expect(markers).to_have_count(3)
    markers.nth(0).hover()
    expect(question).to_have_text('Question 3')
    expect(answer).to_have_text('Answer 3')
    markers.nth(1).hover()
    expect(answer).to_have_text('Answer 4')

    page.locator('main').evaluate('node => { node.scrollTop = 0; }')
    expect(markers).to_have_count(5)
    for number in range(1, 6):
        markers.nth(number - 1).hover()
        expect(question).to_have_text(f'Question {number}')
        expect(answer).to_have_text(f'Answer {number}')
    expect(page.locator('article .markdown').filter(has_text='Answer 4')).to_have_count(0)

    markers.nth(3).click()
    expect(page.locator('[data-cgp-nav-highlight]')).to_contain_text('Answer 4')
    expect(markers.nth(3)).to_have_attribute('aria-current', 'location')
    expect(markers).to_have_count(5)

    page.evaluate("() => { history.replaceState({}, '', '?model=fixture'); }")
    expect(markers).to_have_count(5)
    markers.nth(3).hover()
    expect(answer).to_have_text('Answer 4')
    assert page.evaluate("""() => {
        history.pushState({}, '', '/c/other-fixture');
        return document.querySelectorAll('.cgp-nav-marker').length;
    }""") == 0
    expect(answer).to_be_hidden()

    # The old conversation can stay mounted while the new replies appear.
    page.evaluate("""() => {
        const cached = [...turns.children];
        mount([8]);
        turns.prepend(...cached);
    }""")
    expect(markers).to_have_count(1)
    markers.first.hover()
    expect(question).to_have_text('Question 8')
    expect(answer).to_have_text('Answer 8')

    page.go_back()
    expect(markers).to_have_count(3)
    markers.nth(1).hover()
    expect(answer).to_have_text('Answer 4')

    page.go_forward()
    expect(markers).to_have_count(1)
    markers.first.hover()
    expect(answer).to_have_text('Answer 8')

    page.evaluate("() => { history.replaceState({}, '', '/c/replacement-fixture'); }")
    expect(markers).to_have_count(0)
    page.evaluate('mount([9])')
    expect(markers).to_have_count(1)
    markers.first.hover()
    expect(answer).to_have_text('Answer 9')

    # A later render can update only the text nodes of an existing turn.
    page.evaluate("""() => {
        history.replaceState({}, '', '/c/reused-fixture');
        setTimeout(() => {
            turns.querySelector('[data-chatgpt-search-unit-key$=":user"]').firstChild.nodeValue = 'Reused question';
            turns.querySelector('.markdown').firstChild.nodeValue = 'Reused answer';
        }, 500);
    }""")
    expect(markers).to_have_count(0)
    expect(markers).to_have_count(1)
    markers.first.hover()
    expect(question).to_have_text('Reused question')
    expect(answer).to_have_text('Reused answer')
    assert not errors, errors
    browser.close()
    print('PASS: retained history, remount jump, push/replace navigation, back and forward, reused turn text')
