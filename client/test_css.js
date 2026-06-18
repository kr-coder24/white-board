const fs = require('fs');
const css = fs.readFileSync('css_output.txt', 'utf8');
const index = css.indexOf('.flex{');
if (index !== -1) {
  console.log('Found .flex! Context: ', css.substring(index, index + 50));
} else {
  console.log('Not found!');
}
