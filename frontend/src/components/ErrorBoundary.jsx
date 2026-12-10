import { Component } from "react";

// Filet de sécurité : si un écran plante (donnée inattendue, bug), on affiche
// un message avec un bouton pour repartir de l'accueil, au lieu d'une page
// blanche qui obligerait à tuer l'application.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, resetKey: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Erreur d'affichage SafeRoute :", error, info?.componentStack);
  }

  handleReset = () => {
    this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }));
  };

  render() {
    if (this.state.error) {
      return (
        <div className="home-screen">
          <div className="home-card crash-card">
            <h2>Oups, quelque chose s&apos;est mal passé.</h2>
            <p>L&apos;écran a rencontré une erreur inattendue.</p>
            <button type="button" className="home-submit" onClick={this.handleReset}>
              Revenir à l&apos;accueil
            </button>
          </div>
        </div>
      );
    }
    // La clé change à chaque réinitialisation : les écrans repartent de zéro.
    return <div key={this.state.resetKey} className="app-root">{this.props.children}</div>;
  }
}
