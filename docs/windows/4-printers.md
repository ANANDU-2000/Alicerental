# Printers: 80 mm, 58 mm, A4, A5 and PDF

The app uses the normal Windows print dialog. This is the most reliable way: it works with every printer that has a Windows driver (thermal receipt printers included), lets you pick the printer each time, and shows a preview. Printing **never** marks a bill as paid.

## Set up a thermal printer (80 mm or 58 mm)

1. Install the printer's Windows driver from the maker's website (Epson TM, TVS, Xprinter, Rugtek and others all have one). Connect by USB or network.
2. Windows Settings > Bluetooth & devices > Printers & scanners: check it appears and print a Windows test page.
3. Open the printer's **Printing preferences**: set paper width to 80 mm (or 58 mm), length to "Receipt" or the longest roll option, and turn on auto-cut if you want it.

## Print a bill

1. Open the booking > **Bill** (or Receipt / Invoice).
2. Pick the paper size at the top: **80 mm**, **58 mm**, **A4** or **A5**. The app remembers it for next time.
3. Press **Print**. In the Windows dialog:
   - **Printer**: your thermal printer for 80/58 mm, your normal printer for A4/A5.
   - **Margins**: None (thermal) or Default (A4/A5).
   - **Scale**: 100% (Actual size).
   - **Headers and footers**: off.
4. Print. You can print the same bill again as many times as needed; the bill number stays the same.

**PDF**: press **PDF** (saved in Downloads), or choose **Microsoft Print to PDF** as the printer.

## If printing fails

- "Couldn't open the print dialog": check a printer is installed in Windows Settings > Printers.
- Text cut off on the right: the printer is set to a wider paper than the roll, or scale is not 100%.
- Very small text on A4: you picked 80 mm in the app; switch to A4.
- Nothing comes out: the app can't see whether paper is loaded or the printer is on. Check the printer's own light and its queue in Windows Settings > Printers.
