# CUBI ART

Editor para diseñar figuras de cubos de papel, capa por capa y en 3D.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| Pincel | Agrega un cubo del color elegido |
| Borrador | Quita un cubo |
| Cubeta | Cambia de color todos los cubos contiguos del mismo color |
| Cuentagotas | Toma el color de un cubo |

El color se elige en la rueda, con el código hex o en la paleta.

## Lienzo

| Acción | Resultado |
|---|---|
| Clic izquierdo | Usa la herramienta |
| Clic derecho | Borra |
| Arrastrar con la rueda presionada | Mueve el lienzo |
| Rueda | Acerca o aleja |
| `RePág` / `AvPág` | Capa de adelante / de atrás |

Un cubo nuevo va pegado por un lado a otro, nunca en diagonal. Los lugares permitidos se ven con línea punteada.

## Capas

- La capa 1 queda al fondo; la de arriba en la lista queda al frente.
- El panel **Capas** agrega, duplica, mueve y borra la capa activa.
- La capa vecina se ve transparente como guía.

## Vista 3D

Botón **Ver en 3D**.

| Acción | Resultado |
|---|---|
| Clic en una cara | Agrega un cubo pegado a esa cara |
| `Shift` + clic | Repinta el cubo |
| Clic derecho en un cubo | Quita el cubo |
| Arrastrar fuera de los cubos, o con la rueda presionada | Gira la vista |
| Rueda | Acerca o aleja |

- En un lienzo vacío, haz clic en el cubo transparente para empezar.
- Si pones un cubo delante o detrás de todo, se crea una capa nueva.
- Los cubos que quedan tapados se editan desde las capas.

## Atajos

| Atajo o botón | Resultado |
|---|---|
| `Ctrl` + `Z` / `Ctrl` + `Y` | Deshacer / rehacer |
| `Esc` | Cierra la ventana abierta |
| `▢` | Ajusta el dibujo a la pantalla |
| `Normal` / `Inv.` | Ver el dibujo como espejo |
| Clic en el nombre del archivo | Cambiarle el nombre |

## Archivo

- **Nuevo**: lienzo vacío.
- **Abrir**: tus dibujos guardados o un archivo `.cub`. Desde aquí también se borran.
- **Guardar**: guarda el dibujo y actualiza los cambios.
- **Guardar como**: guarda una copia aparte.
- **Exportar como**: imagen `.png` o `.jpg`, o archivo `.cub`.
- **Iniciar sesión**: con un enlace que llega a tu correo. Se necesita para guardar y abrir tus dibujos.

## Análisis

El botón **Análisis** muestra el tamaño final de la figura (ancho, largo y profundidad) y su precio,
con cubos de 2x2 cm y de 3x3 cm.
