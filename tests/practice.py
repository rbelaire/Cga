"""Run against vite --mode seed --port 5191. Requires playwright, Chromium, openpyxl and pdftotext."""
from pathlib import Path
import shutil
import subprocess
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect

folder = Path('../work/practice')
folder.mkdir(exist_ok=True, parents=True)
base = 'http://localhost:5191/#/'


def exercise(page, size):
    def button(name):
        page.get_by_role('button', name=name, exact=True).click()

    def visit(path):
        page.goto(base + path)

    def publish():
        button('Publish results')
        button('Publish')
        page.get_by_text('Results published.').wait_for()

    def undo():
        visit('admin/history')
        button('Restore')
        page.get_by_role('button', name='Restore', exact=True).last.click()
        page.get_by_text('Restored.', exact=False).first.wait_for()

    visit('admin?event=2026-02&step=field')
    page.get_by_text('Practice mode.', exact=False).first.wait_for()
    # Seed the large fixture only. All event operations run through the UI.
    if size == 120:
        page.evaluate("""async () => {
          const dbUrl = performance.getEntriesByType('resource').map(entry => entry.name)
            .find(url => new URL(url).pathname === '/src/db.js')
          const { DB, practiceMode } = await import(dbUrl)
          if (!practiceMode) throw new Error('Practice mode required')
          await DB.saveMembers(Array.from({length:120}, (_, i) => ({
            name:'Golfer '+(i+1), ptm:30, rounds:9, history:[30,30,30,30,30,30,30]
          })))
        }""")
        names = [f'Golfer {i}' for i in range(1, 121)]
    else:
        names = ['Ada Player', 'Bea Player', 'Eve Player']
    for name in names[:-1]:
        page.get_by_label(name+' · PTM').check()
    button('Mark every entered player paid')
    button('Mark paid')
    page.get_by_label(names[-1]+' · PTM').check()
    page.get_by_text(f'{size} entered · {size-1} paid').wait_for()
    page.get_by_text('Assign flights', exact=True).click()
    page.get_by_placeholder('Extra flight name').fill('6th Flight')
    button('Add a flight')
    button('Sort by points to make')
    page.get_by_text('Flights were sorted', exact=False).wait_for()
    if size == 3:
        button('Bea Player')
        page.locator('section').filter(has_text='6th Flight').get_by_role('button',name='Move Bea Player here').click()
    button('2. Pairings')
    button('Build groups')
    page.get_by_text('Pairing 1', exact=True).first.wait_for()
    visit('pairings/2026-02')
    page.get_by_text('Pairing 1',exact=True).first.wait_for()
    if size == 120:
        page.get_by_text('Pairing 30', exact=True).first.wait_for()
    visit('admin?event=2026-02&step=scores')
    page.get_by_label('Score for '+names[0], exact=True).fill('x')
    button('Save and review')
    page.get_by_text('Enter a score or WD for', exact=False).wait_for()
    assert not page.get_by_text('Publish results', exact=True).count()
    page.get_by_text('Edit scores').click()
    scores = ['40', '0'] + ['30']*(size-3) + ['WD']
    page.locator('textarea').fill('\n'.join(f'{name},{value}' for name,value in zip(names,scores)))
    button('Apply pasted scores')
    button('Save and review')
    page.get_by_text(f'{size} entered · 1 withdrawn').wait_for()
    publish()
    page.get_by_text('View public results').click()
    expect(page.locator('tr').filter(has_text='WD')).to_have_count(1)
    expect(page.locator('tbody tr')).to_have_count(size)
    expect(page.locator('tbody tr').filter(has_text='Player, Ada' if size == 3 else '1, Golfer').first).to_contain_text('40')
    print('Published',size, flush=True)
    visit('')
    expect(page.get_by_role('link', name='Results', exact=True)).to_have_count(1)
    expect(page.get_by_role('link', name='Pairings', exact=True)).to_have_count(1)
    visit('admin/exports')
    page.locator('select').select_option('2026-02')
    for name in ['Results (PDF)', 'Results (Excel)', 'Pairings (PDF)', 'Field roster (Excel)', 'Birdie pool (Excel)', 'Payout (Excel)', 'Points to make (Excel)', 'Field roster (PDF)', 'Credits (Excel)', 'Credits (PDF)', 'Event sheet (PDF)', 'Points to make (PDF)']:
        with page.expect_download(timeout=12000) as pending:
            button(name)
        download = pending.value
        path = folder / f'{size}-{download.suggested_filename}'
        download.save_as(path)
        if path.suffix == '.pdf':
            text = subprocess.check_output(['pdftotext', str(path), '-']).decode()
            assert len(text.strip()) > 30, name
            if name == 'Results (PDF)':
                assert '6th Flight' in text and 'WD' in text
        else:
            book = load_workbook(path, read_only=True)
            assert book.sheetnames
            if name == 'Results (Excel)':
                assert '6th Flight' in book.sheetnames
                rows = [r for sheet in book for r in list(sheet.values)[1:]]
                assert len(rows) == size
                assert any(r[0] == 'WD' for r in rows)
                assert any(r[3] == 0 for r in rows)
            book.close()
        print('Opened',name,flush=True)
    visit('admin?event=2026-02&step=review')
    publish()
    visit('standings')
    expect(page.locator('tbody tr')).to_have_count(size-1 if size == 3 else size+1)
    if size == 3:
        for name in ['Ada','Bea']:
            expect(page.locator('tr').filter(has_text='Player, '+name)).to_contain_text('700')
        visit('admin?event=2026-03&step=field')
        page.get_by_label('Ada Player · PTM').check()
        button('3. Scores')
        page.get_by_label('Score for Ada Player').fill('40')
        button('Save and review')
        publish()
        visit('admin?event=2026-02&step=scores')
        page.get_by_label('Score for Ada Player').fill('29')
        button('Save and review')
        publish()
        visit('standings')
        expect(page.locator('tr').filter(has_text='Player, Ada')).to_contain_text('1050')
        button('Points to make')
        expect(page.locator('tr').filter(has_text='Player, Ada')).to_contain_text('40, 29, 34, 36, 33, 35, 32')
        undo()
        visit('standings')
        button('Points to make')
        expect(page.locator('tr').filter(has_text='Player, Ada')).to_contain_text('40, 40, 34, 36, 33, 35, 32')
        undo()
        print('PASS consecutive events, earlier correction and undo',flush=True)
    undo()
    visit('tournaments/2026-02')
    expect(page.locator('tbody tr')).to_have_count(size)
    undo()
    visit('tournaments/2026-02')
    page.get_by_text('Results are not posted yet.').wait_for()
    visit('standings')
    expect(page.locator('tr').filter(has_text='Player, Ada')).to_contain_text('350')
    print('PASS publish, republish and both restores',size,flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    for width, count in [(390,3), (1280,120)]:
        context = browser.new_context(viewport={'width':width,'height':850})
        context.tracing.start(screenshots=True, snapshots=True, sources=True)
        page = context.new_page()
        errors = []
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.set_default_timeout(5000)
        try:
            exercise(page,count)
            assert not errors, errors
        except Exception:
            print(page.locator('body').inner_text()[:1200], errors)
            raise
        finally:
            context.tracing.stop(path=folder / f'trace-{width}.zip')
            context.close()
