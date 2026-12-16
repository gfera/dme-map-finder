// Only the PrimeVue components the app actually uses. Add one here when you start using another.
import global from './global.js';
import accordion from './accordion';
import button from './button';
import fileupload from './fileupload';
import message from './message';
import ripple from './ripple';
import scrollpanel from './scrollpanel';
import toolbar from './toolbar';

export default {
    global,
    directives: { ripple },
    accordion,
    button,
    fileupload,
    message,
    scrollpanel,
    toolbar
};
