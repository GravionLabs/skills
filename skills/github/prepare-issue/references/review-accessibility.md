### Accessibility

For a program with a user interface. The project's style guide (skill `ui-styleguide`) applies where one exists.

Check, with the evidence to give:

- Every control has a name: file and symbol, or the output of an accessibility checker.
- Images and icons that carry meaning have a text alternative: file and element.
- The main tasks work with the keyboard alone, focus is visible and in order: keys pressed and what happened.
- Contrast of text and controls in each theme: measured ratio with both colors (4.5:1 text, 3:1 large text and controls).
- Errors and status changes are announced: file and symbol of the live region or association, or screen reader output.
- Page language, title and heading order: file and element.
- Zoom to 200 % and a 320 px wide window lose no content or function: screen, size and what is cut.

Severity:

- High: a main task cannot be done with a keyboard or a screen reader.
- Medium: the task can be done, with a detour or missing information.
- Low: a departure from a guideline that hinders nobody's task.

Needs a running application: keyboard, focus, screen reader, rendered contrast and zoom. Names, alternatives and fixed colors can be read in the source.
